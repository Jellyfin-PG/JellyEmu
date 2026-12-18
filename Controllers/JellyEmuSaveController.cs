using System.IO;
using System.Linq;
using System.Net.Mime;
using System.Text.Json;
using JellyEmu.Services;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace JellyEmu.Controllers
{
    /// <summary>
    /// Handles save-state CRUD, SRAM CRUD, slot management, save listing, and save screenshots.
    /// Routes: /jellyemu/save/*, /jellyemu/sram/*, /jellyemu/slot/*, /jellyemu/saves/*,
    ///         /jellyemu/save-screenshot/*
    /// </summary>
    [Authorize]
    public class JellyEmuSaveController : JellyEmuBaseController
    {
        public JellyEmuSaveController(
            ILibraryManager libraryManager,
            IApplicationPaths appPaths,
            ILogger<JellyEmuSaveController> logger,
            JellyEmuEjsManager ejsManager,
            JellyEmuSessionService sessionService,
            IHttpClientFactory httpClientFactory)
            : base(libraryManager, appPaths, logger, ejsManager, sessionService, httpClientFactory) { }

        private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, SemaphoreSlim> _fileWriteLocks = new(StringComparer.OrdinalIgnoreCase);

        private static SemaphoreSlim GetPathLock(string path) =>
            _fileWriteLocks.GetOrAdd(path, _ => new SemaphoreSlim(1, 1));

        private static void TryDeleteFile(string path)
        {
            try
            {
                if (System.IO.File.Exists(path))
                    System.IO.File.Delete(path);
            }
            catch { }
        }

        /// <summary>
        /// Returns 200 if a save state exists for the given user/item/slot, 404 otherwise.
        /// If slot is omitted, returns 200 if a save state exists in any slot for this item.
        /// Path: HEAD /jellyemu/save/{itemId}/{userId}
        /// Path: HEAD /jellyemu/save/{itemId}/{userId}/{slot}
        /// </summary>
        [HttpHead("/jellyemu/save/{itemId}/{userId}")]
        [HttpHead("/jellyemu/save/{itemId}/{userId}/{slotRoute:int}")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public IActionResult HeadSave(string itemId, string userId, [FromQuery] int? slot, [FromRoute] int? slotRoute = null)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");
            if (!VerifyUser(userId)) return Forbid();

            var targetSlot = slot ?? slotRoute;
            var saveInfo = FindSaveInfo(userId, itemId, targetSlot);
            if (saveInfo.HasValue)
            {
                Response.Headers["last-modified"] = saveInfo.Value.LastWriteUtc.ToString("R");
                Response.Headers["accept-ranges"] = "bytes";
                Response.ContentLength = saveInfo.Value.Length;
                return Ok();
            }

            return NotFound();
        }

        /// <summary>
        /// Checks whether a save state exists without returning 404 for empty slots.
        /// Path: GET /jellyemu/save/exists/{itemId}/{userId}
        /// Path: GET /jellyemu/save/exists/{itemId}/{userId}/{slot}
        /// </summary>
        [HttpGet("/jellyemu/save/exists/{itemId}/{userId}")]
        [HttpGet("/jellyemu/save/exists/{itemId}/{userId}/{slotRoute:int}")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public IActionResult GetSaveExists(string itemId, string userId, [FromQuery] int? slot, [FromRoute] int? slotRoute = null)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");
            if (!VerifyUser(userId)) return Forbid();

            var targetSlot = slot ?? slotRoute;
            var lastModified = FindSaveLastModified(userId, itemId, targetSlot);
            return Ok(new
            {
                exists = lastModified.HasValue,
                lastModified = lastModified?.ToString("O")
            });
        }

        private DateTime? FindSaveLastModified(string userId, string itemId, int? targetSlot)
            => FindSaveInfo(userId, itemId, targetSlot)?.LastWriteUtc;

        private (DateTime LastWriteUtc, long Length)? FindSaveInfo(string userId, string itemId, int? targetSlot)
        {
            if (targetSlot.HasValue)
            {
                var path = GetSavePath(userId, itemId, Math.Max(1, targetSlot.Value));
                if (!System.IO.File.Exists(path)) return null;
                var fi = new FileInfo(path);
                return (fi.LastWriteTimeUtc, fi.Length);
            }

            var userDir = GetSafeUserSavesDir(userId);
            if (Directory.Exists(userDir))
            {
                var slotDirs = Directory.GetDirectories(userDir, "slot*")
                    .Where(d => int.TryParse(Path.GetFileName(d).AsSpan(4), out _))
                    .Select(d => int.Parse(Path.GetFileName(d).AsSpan(4)));

                foreach (var slotNumber in slotDirs)
                {
                    var stateFile = GetSafeSaveFilePath(userId, itemId, slotNumber, "state");
                    if (System.IO.File.Exists(stateFile))
                    {
                        var fi = new FileInfo(stateFile);
                        return (fi.LastWriteTimeUtc, fi.Length);
                    }
                }
            }

            return null;
        }

        /// <summary>
        /// Downloads the binary save state for a given user/item/slot.
        /// Path: GET /jellyemu/save/{itemId}/{userId}
        /// Path: GET /jellyemu/save/{itemId}/{userId}/{slot}
        /// </summary>
        [HttpGet("/jellyemu/save/{itemId}/{userId}")]
        [HttpGet("/jellyemu/save/{itemId}/{userId}/{slotRoute:int}")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public IActionResult GetSave(string itemId, string userId, [FromQuery] int? slot, [FromRoute] int? slotRoute = null)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");
            if (!VerifyUser(userId)) return Forbid();

            var slotNum = Math.Max(1, slot ?? slotRoute ?? 1);
            var cacheKey = JellyEmuCacheKeys.Save(itemId, userId, slotNum);
            if (CacheService.TryGetValue<byte[]>(cacheKey, out var cachedBytes) && cachedBytes != null)
            {
                Logger.LogInformation("[JellyEmu] Pipeline STAGE 3 (Server Send): Serving save from cache for item {ItemId} user {UserId} slot {Slot} ({Bytes} bytes)",
                    SanitizeForLog(itemId), SanitizeForLog(userId), slotNum, cachedBytes.Length);
                return File(cachedBytes, "application/octet-stream", $"{itemId}.state", enableRangeProcessing: true);
            }

            var path = GetSavePath(userId, itemId, slotNum);
            if (!System.IO.File.Exists(path))
            {
                Logger.LogInformation("[JellyEmu] No save found for item {ItemId} user {UserId} slot {Slot}",
                    SanitizeForLog(itemId), SanitizeForLog(userId), slotNum);
                return NotFound();
            }

            var fileInfo = new System.IO.FileInfo(path);
            Logger.LogInformation("[JellyEmu] Pipeline STAGE 3 (Server Send): Serving save for item {ItemId} user {UserId} slot {Slot} ({Bytes} bytes)",
                SanitizeForLog(itemId), SanitizeForLog(userId), slotNum, fileInfo.Length);

            if (CacheService.ShouldCacheBinary(fileInfo.Length))
            {
                var bytes = System.IO.File.ReadAllBytes(path);
                CacheService.Set(cacheKey, bytes, slidingExpiration: TimeSpan.FromMinutes(60));
                return File(bytes, "application/octet-stream", $"{itemId}.state", enableRangeProcessing: true);
            }

            var stream = System.IO.File.OpenRead(path);
            return File(stream, "application/octet-stream", $"{itemId}.state", enableRangeProcessing: true);
        }

        /// <summary>
        /// Uploads and stores a binary save state into the specified (or default slot 1).
        /// Path: POST /jellyemu/save/{itemId}/{userId}
        /// Path: POST /jellyemu/save/{itemId}/{userId}/{slot}
        /// Body: Raw binary save data.
        /// </summary>
        [HttpPost("/jellyemu/save/{itemId}/{userId}")]
        [HttpPost("/jellyemu/save/{itemId}/{userId}/{slotRoute:int}")]
        [Authorize]
        [DisableRequestSizeLimit]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        public async Task<IActionResult> PostSave(string itemId, string userId, [FromQuery] int? slot, [FromRoute] int? slotRoute = null)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");

            if (!VerifyUser(userId)) return Forbid();
            if (Request.ContentLength is 0)
                return BadRequest("Empty save body.");

            var slotNum = Math.Max(1, slot ?? slotRoute ?? 1);
            var path = GetSavePath(userId, itemId, slotNum);
            var tempPath = $"{path}.{Guid.NewGuid():N}.tmp";

            try
            {
                using (var fs = System.IO.File.Create(tempPath))
                    await Request.Body.CopyToAsync(fs, HttpContext.RequestAborted);

                var writtenFile = new System.IO.FileInfo(tempPath);
                if (writtenFile.Length < 50)
                {
                    Logger.LogWarning("Save State too small.");
                    TryDeleteFile(tempPath);
                    return BadRequest("Save state was empty or corrupt.");
                }

                var pathLock = GetPathLock(path);
                await pathLock.WaitAsync(HttpContext.RequestAborted).ConfigureAwait(false);
                try
                {
                    Logger.LogInformation("[JellyEmu] Pipeline STAGE 2 (Server Receive): Saved state for item {ItemId} user {UserId} slot {Slot} ({Bytes} bytes)",
                        SanitizeForLog(itemId), SanitizeForLog(userId), slotNum, writtenFile.Length);
                    System.IO.File.Move(tempPath, path, overwrite: true);

                    // Warm cache for fast subsequent loads when under binary cache limit, otherwise evict
                    var saveCacheKey = JellyEmuCacheKeys.Save(itemId, userId, slotNum);
                    if (CacheService.ShouldCacheBinary(writtenFile.Length))
                    {
                        var cachedBytes = await System.IO.File.ReadAllBytesAsync(path, HttpContext.RequestAborted).ConfigureAwait(false);
                        CacheService.Set(saveCacheKey, cachedBytes, slidingExpiration: TimeSpan.FromMinutes(60));
                    }
                    else
                    {
                        CacheService.Evict(saveCacheKey);
                    }
                }
                finally
                {
                    pathLock.Release();
                }
                CacheService.Evict(JellyEmuCacheKeys.SaveSlots(itemId, userId));
                CacheService.Evict(JellyEmuCacheKeys.UserSaves(userId));
            }
            catch (OperationCanceledException) when (HttpContext.RequestAborted.IsCancellationRequested)
            {
                TryDeleteFile(tempPath);
                return StatusCode(499);
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] Failed to write save state for item {ItemId} user {UserId} slot {Slot}",
                    SanitizeForLog(itemId), SanitizeForLog(userId), slotNum);
                TryDeleteFile(tempPath);
                throw;
            }
            return Ok();
        }

        private sealed record SaveUploadSession(string ItemId, string UserId, int SlotNum, string TargetPath, string PartPath, DateTime CreatedAt);
        private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, SaveUploadSession> _saveSessions = new();

        [HttpPost("/jellyemu/save/{itemId}/{userId}/start")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        public IActionResult StartChunkedSave(string itemId, string userId, [FromQuery] int? slot)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");
            if (!VerifyUser(userId)) return Forbid();

            var slotNum = Math.Max(1, slot ?? 1);
            var targetPath = GetSavePath(userId, itemId, slotNum);
            var uploadId = Guid.NewGuid().ToString("N");
            var partPath = $"{targetPath}.{uploadId}.part";

            try
            {
                System.IO.File.WriteAllBytes(partPath, Array.Empty<byte>());
                var cutoff = DateTime.UtcNow.AddHours(-2);
                foreach (var kv in _saveSessions)
                {
                    if (kv.Value.CreatedAt < cutoff && _saveSessions.TryRemove(kv.Key, out var stale))
                    {
                        try { if (System.IO.File.Exists(stale.PartPath)) System.IO.File.Delete(stale.PartPath); } catch { }
                    }
                }

                _saveSessions[uploadId] = new SaveUploadSession(itemId, userId, slotNum, targetPath, partPath, DateTime.UtcNow);
                return Ok(new { uploadId });
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                Logger.LogWarning(ex, "Failed to start chunked save upload for item {ItemId}", SanitizeForLog(itemId));
                return BadRequest("Could not start save upload.");
            }
        }

        [HttpPost("/jellyemu/save/{itemId}/{userId}/chunk/{uploadId}")]
        [Authorize]
        [RequestSizeLimit(32 * 1024 * 1024)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> AppendSaveChunk(string itemId, string userId, string uploadId)
        {
            if (!VerifyUser(userId)) return Forbid();
            if (!_saveSessions.TryGetValue(uploadId, out var session) ||
                !string.Equals(session.ItemId, itemId, StringComparison.Ordinal) ||
                !string.Equals(session.UserId, userId, StringComparison.Ordinal))
            {
                return NotFound("Save upload session not found.");
            }

            await using var fs = new FileStream(session.PartPath, FileMode.Append, FileAccess.Write, FileShare.None, 65536, useAsync: true);
            await Request.Body.CopyToAsync(fs, HttpContext.RequestAborted).ConfigureAwait(false);
            return Ok(new { received = true });
        }

        [HttpPost("/jellyemu/save/{itemId}/{userId}/finish/{uploadId}")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> FinishChunkedSave(string itemId, string userId, string uploadId)
        {
            if (!VerifyUser(userId)) return Forbid();
            if (!_saveSessions.TryRemove(uploadId, out var session) ||
                !string.Equals(session.ItemId, itemId, StringComparison.Ordinal) ||
                !string.Equals(session.UserId, userId, StringComparison.Ordinal))
            {
                return NotFound("Save upload session not found.");
            }

            try
            {
                var writtenFile = new FileInfo(session.PartPath);
                if (!writtenFile.Exists || writtenFile.Length < 50)
                {
                    if (writtenFile.Exists) System.IO.File.Delete(session.PartPath);
                    return BadRequest("Save state was empty or corrupt.");
                }

                System.IO.File.Move(session.PartPath, session.TargetPath, overwrite: true);
                Logger.LogInformation("[JellyEmu] Pipeline STAGE 2 (Server Receive): Saved chunked state for item {ItemId} user {UserId} slot {Slot} ({Bytes} bytes)",
                    SanitizeForLog(itemId), SanitizeForLog(userId), session.SlotNum, writtenFile.Length);

                var saveCacheKey = JellyEmuCacheKeys.Save(itemId, userId, session.SlotNum);
                if (CacheService.ShouldCacheBinary(writtenFile.Length))
                {
                    var cachedBytes = await System.IO.File.ReadAllBytesAsync(session.TargetPath, HttpContext.RequestAborted).ConfigureAwait(false);
                    CacheService.Set(saveCacheKey, cachedBytes, slidingExpiration: TimeSpan.FromMinutes(60));
                }
                else
                {
                    CacheService.Evict(saveCacheKey);
                }
                CacheService.Evict(JellyEmuCacheKeys.SaveSlots(itemId, userId));
                CacheService.Evict(JellyEmuCacheKeys.UserSaves(userId));
                return Ok();
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                Logger.LogWarning(ex, "Failed to finalize chunked save for item {ItemId}", SanitizeForLog(itemId));
                try { if (System.IO.File.Exists(session.PartPath)) System.IO.File.Delete(session.PartPath); } catch { }
                return BadRequest("Could not finalize save.");
            }
        }

        [HttpPost("/jellyemu/save/{itemId}/{userId}/abort/{uploadId}")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        public IActionResult AbortChunkedSave(string itemId, string userId, string uploadId)
        {
            if (_saveSessions.TryRemove(uploadId, out var session) &&
                string.Equals(session.ItemId, itemId, StringComparison.Ordinal) &&
                string.Equals(session.UserId, userId, StringComparison.Ordinal))
            {
                try { if (System.IO.File.Exists(session.PartPath)) System.IO.File.Delete(session.PartPath); } catch { }
            }
            return Ok(new { aborted = true });
        }

        /// <summary>
        /// Deletes a save state. Only the authenticated owner may delete their own saves.
        /// Path: DELETE /jellyemu/save/{itemId}/{userId}
        /// Path: DELETE /jellyemu/save/{itemId}/{userId}/{slot}
        /// </summary>
        [HttpDelete("/jellyemu/save/{itemId}/{userId}")]
        [HttpDelete("/jellyemu/save/{itemId}/{userId}/{slotRoute:int}")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public IActionResult DeleteSave(string itemId, string userId, [FromQuery] int? slot, [FromRoute] int? slotRoute = null)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");

            if (!VerifyUser(userId))
            {
                Logger.LogWarning("[JellyEmu] Unauthorized delete attempt.");
                return Forbid();
            }

            var slotNum = Math.Max(1, slot ?? slotRoute ?? 1);
            var path = GetSavePath(userId, itemId, slotNum);

            if (!System.IO.File.Exists(path))
            {
                Logger.LogInformation("[JellyEmu] Cannot delete: No save found for item {ItemId} user {UserId} slot {Slot}",
                    SanitizeForLog(itemId), SanitizeForLog(userId), slotNum);
                return NotFound();
            }

            try
            {
                System.IO.File.Delete(path);
                CacheService.Evict(JellyEmuCacheKeys.Save(itemId, userId, slotNum));
                CacheService.Evict(JellyEmuCacheKeys.SaveSlots(itemId, userId));
                CacheService.Evict(JellyEmuCacheKeys.UserSaves(userId));

                Logger.LogInformation("[JellyEmu] Successfully deleted save for item {ItemId} user {UserId} slot {Slot}",
                    SanitizeForLog(itemId), SanitizeForLog(userId), slotNum);
                return NoContent();
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] Failed to delete save file for item {ItemId} user {UserId} slot {Slot}",
                    SanitizeForLog(itemId), SanitizeForLog(userId), slotNum);
                return StatusCode(StatusCodes.Status500InternalServerError);
            }
        }

        /// <summary>
        /// Returns all save slots that exist for a given item and user.
        /// Path: GET /jellyemu/save-slots/{itemId}/{userId}
        /// Path: GET /jellyemu/save/slots/{itemId}/{userId}
        /// Path: GET /jellyemu/saves/{itemId}/{userId}
        /// </summary>
        [HttpGet("/jellyemu/save-slots/{itemId}/{userId}")]
        [HttpGet("/jellyemu/save/slots/{itemId}/{userId}")]
        [HttpGet("/jellyemu/saves/{itemId}/{userId}")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public IActionResult GetItemSaveSlots(string itemId, string userId)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");
            if (!VerifyUser(userId)) return Forbid();

            var cacheKey = JellyEmuCacheKeys.SaveSlots(itemId, userId);
            if (CacheService.TryGetValue<List<object>>(cacheKey, out var cachedSlots) && cachedSlots != null)
            {
                return Ok(cachedSlots);
            }

            var userDir = GetSafeUserSavesDir(userId);
            if (!Directory.Exists(userDir))
            {
                var empty = new List<object>();
                CacheService.Set(cacheKey, empty, slidingExpiration: TimeSpan.FromMinutes(60));
                return Ok(empty);
            }

            var results = new List<object>();
            var slotNumbers = Directory.GetDirectories(userDir, "slot*")
                .Where(d => int.TryParse(Path.GetFileName(d).AsSpan(4), out _))
                .Select(d => int.Parse(Path.GetFileName(d).AsSpan(4)));

            foreach (var slotNumber in slotNumbers)
            {
                var stateFile = GetSafeSaveFilePath(userId, itemId, slotNumber, "state");
                if (System.IO.File.Exists(stateFile))
                {
                    var fi = new System.IO.FileInfo(stateFile);
                    results.Add(new
                    {
                        slot = slotNumber,
                        sizeBytes = fi.Length,
                        lastModified = fi.LastWriteTimeUtc.ToString("o"),
                        hasScreenshot = System.IO.File.Exists(GetSaveScreenshotPath(userId, itemId, slotNumber)),
                        downloadUrl = $"/jellyemu/save/{itemId}/{userId}?slot={slotNumber}"
                    });
                }
            }

            results.Sort((a, b) =>
            {
                var aSlot = (int)a.GetType().GetProperty("slot")!.GetValue(a)!;
                var bSlot = (int)b.GetType().GetProperty("slot")!.GetValue(b)!;
                return aSlot.CompareTo(bSlot);
            });

            CacheService.Set(cacheKey, results, slidingExpiration: TimeSpan.FromMinutes(60));
            return Ok(results);
        }

        /// <summary>
        /// Returns all save states for a user, enriched with library metadata.
        /// Path: GET /jellyemu/saves/{userId}
        /// </summary>
        [HttpGet("/jellyemu/saves/{userId}")]
        [Authorize]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        public IActionResult ListSaves(string userId)
        {
            if (!IsValidId(userId))
                return BadRequest("Invalid user ID.");

            if (!VerifyUser(userId)) return Forbid();

            var cacheKey = JellyEmuCacheKeys.UserSaves(userId);
            if (CacheService.TryGetValue<List<object>>(cacheKey, out var cachedList) && cachedList != null)
            {
                return Ok(cachedList);
            }

            var userDir = GetSafeUserSavesDir(userId);
            if (!Directory.Exists(userDir))
            {
                var empty = new List<object>();
                CacheService.Set(cacheKey, empty, slidingExpiration: TimeSpan.FromMinutes(30));
                return Ok(empty);
            }

            var knownRegions = KnownRegions;
            var results = new List<object>();
            var slotDirs = Directory.GetDirectories(userDir, "slot*")
                .Where(d => int.TryParse(Path.GetFileName(d).AsSpan(4), out _));

            foreach (var slotDir in slotDirs)
            {
                var slotNumber = int.Parse(Path.GetFileName(slotDir).AsSpan(4));

                foreach (var stateFile in Directory.GetFiles(slotDir, "*.state"))
                {
                    var itemId = Path.GetFileNameWithoutExtension(stateFile);
                    if (!IsValidId(itemId)) continue;

                    var fi = new System.IO.FileInfo(stateFile);
                    var (gameName, platform, region, hasArt) = ResolveItemMetadata(itemId, knownRegions);

                    results.Add(new
                    {
                        itemId,
                        gameName,
                        platform,
                        region,
                        slot         = slotNumber,
                        sizeBytes    = fi.Length,
                        lastModified = fi.LastWriteTimeUtc.ToString("o"),
                        hasArt,
                        hasScreenshot = System.IO.File.Exists(GetSaveScreenshotPath(userId, itemId, slotNumber)),
                        downloadUrl   = ToAppUrl($"jellyemu/download/{IssueDownloadTicket(userId, itemId, isSram: false, slotNumber)}"),
                    });
                }
            }

            results.Sort((a, b) =>
            {
                var aDate = (string)a.GetType().GetProperty("lastModified")!.GetValue(a)!;
                var bDate = (string)b.GetType().GetProperty("lastModified")!.GetValue(b)!;
                return string.Compare(bDate, aDate, StringComparison.Ordinal);
            });

            CacheService.Set(cacheKey, results, slidingExpiration: TimeSpan.FromMinutes(30));
            return Ok(results);
        }

        /// <summary>
        /// Returns the save-state screenshot as JSON { dataUrl: "data:image/png;base64,..." }.
        /// Path: GET /jellyemu/save-screenshot/{itemId}/{userId}/{slot}
        /// </summary>
        [HttpGet("/jellyemu/save-screenshot/{itemId}/{userId}/{slot}")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> GetSaveScreenshot(string itemId, string userId, int slot)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");
            if (!VerifyUser(userId)) return Forbid();

            var slotNum = Math.Max(1, slot);
            var cacheKey = JellyEmuCacheKeys.SaveScreenshot(itemId, userId, slotNum);
            if (CacheService.TryGetValue<string>(cacheKey, out var cachedJson) && cachedJson != null)
            {
                Response.Headers["Cache-Control"] = "no-cache";
                return Content(cachedJson, MediaTypeNames.Application.Json);
            }

            var path = GetSaveScreenshotPath(userId, itemId, slotNum);
            if (!System.IO.File.Exists(path)) return NotFound();
            try
            {
                var json = await System.IO.File.ReadAllTextAsync(path).ConfigureAwait(false);
                CacheService.Set(cacheKey, json, slidingExpiration: TimeSpan.FromMinutes(60));
                Response.Headers["Cache-Control"] = "no-cache";
                return Content(json, MediaTypeNames.Application.Json);
            }
            catch (Exception ex) when (ex is IOException or JsonException)
            {
                Logger.LogDebug(ex, "Could not read screenshot data for item {ItemId} user {UserId} slot {Slot}",
                    SanitizeForLog(itemId), SanitizeForLog(userId), slotNum);
                return NotFound();
            }
        }

        /// <summary>
        /// Stores a save-state screenshot.
        /// Body: { "dataUrl": "data:image/png;base64,..." }
        /// Path: POST /jellyemu/save-screenshot/{itemId}/{userId}/{slot}
        /// </summary>
        [HttpPost("/jellyemu/save-screenshot/{itemId}/{userId}/{slot}")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        public async Task<IActionResult> PostSaveScreenshot(string itemId, string userId, int slot)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");

            if (!VerifyUser(userId)) return Forbid();
            var slotNum = Math.Max(1, slot);
            try
            {
                using var reader = new System.IO.StreamReader(Request.Body);
                var body = await reader.ReadToEndAsync().ConfigureAwait(false);
                using var doc = System.Text.Json.JsonDocument.Parse(body);
                var dataUrl = doc.RootElement.TryGetProperty("dataUrl", out var d)
                    ? d.GetString() ?? string.Empty : string.Empty;
                if (!dataUrl.StartsWith("data:image"))
                    return BadRequest("Body must contain a valid dataUrl.");

                var path = GetSaveScreenshotPath(userId, itemId, slotNum);
                await System.IO.File.WriteAllTextAsync(path,
                    System.Text.Json.JsonSerializer.Serialize(new { dataUrl }),
                    System.Text.Encoding.UTF8).ConfigureAwait(false);

                // Evict cache entries
                CacheService.Evict(JellyEmuCacheKeys.SaveScreenshot(itemId, userId, slotNum));
                CacheService.Evict(JellyEmuCacheKeys.SaveSlots(itemId, userId));
                CacheService.Evict(JellyEmuCacheKeys.UserSaves(userId));

                Logger.LogInformation("[JellyEmu] Saved screenshot for item {ItemId} user {UserId} slot {Slot}",
                    SanitizeForLog(itemId), SanitizeForLog(userId), slotNum);
                return Ok(new { saved = true });
            }
            catch (Exception ex) when (ex is IOException or JsonException)
            {
                Logger.LogWarning(ex, "Failed to parse/save screenshot data for item {ItemId} user {UserId} slot {Slot}",
                    SanitizeForLog(itemId), SanitizeForLog(userId), slotNum);
                return BadRequest("Could not read image data.");
            }
        }

        /// <summary>
        /// Saves a captured screenshot into the configured screenshots folder, under a
        /// per-game subfolder so picture libraries group them as albums.
        /// Body: { "dataUrl": "data:image/png;base64,..." }
        /// Path: POST /jellyemu/screenshot/{itemId}
        /// </summary>
        [HttpPost("/jellyemu/screenshot/{itemId}")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> PostLibraryScreenshot(string itemId)
        {
            if (!IsValidId(itemId))
                return BadRequest("Invalid item ID.");

            var folder = Plugin.Instance?.Configuration?.ScreenshotsFolder;
            if (string.IsNullOrWhiteSpace(folder))
                return NotFound("No screenshots folder is configured.");

            var item = LibraryManager.GetItemById(itemId);
            if (item == null)
                return NotFound();

            try
            {
                using var reader = new StreamReader(Request.Body);
                var body = await reader.ReadToEndAsync().ConfigureAwait(false);
                using var doc = JsonDocument.Parse(body);
                var dataUrl = doc.RootElement.TryGetProperty("dataUrl", out var d)
                    ? d.GetString() ?? string.Empty : string.Empty;

                string ext;
                if (dataUrl.StartsWith("data:image/png;base64,", StringComparison.Ordinal)) ext = ".png";
                else if (dataUrl.StartsWith("data:image/jpeg;base64,", StringComparison.Ordinal)) ext = ".jpg";
                else if (dataUrl.StartsWith("data:image/webp;base64,", StringComparison.Ordinal)) ext = ".webp";
                else return BadRequest("Body must contain a valid image dataUrl.");

                var bytes = Convert.FromBase64String(dataUrl[(dataUrl.IndexOf(',') + 1)..]);
                if (bytes.Length == 0 || bytes.Length > 20 * 1024 * 1024)
                    return BadRequest("Screenshot image is empty or too large.");

                var safeName = GetSafeScreenshotName(item.Name, itemId);
                var root = Path.GetFullPath(folder);
                var gameDir = Path.GetFullPath(Path.Join(root, safeName));
                if (!gameDir.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.Ordinal))
                    return BadRequest("Invalid game name for screenshot folder.");

                Directory.CreateDirectory(gameDir);
                var stamp = DateTime.Now.ToString("yyyy-MM-dd HH-mm-ss", System.Globalization.CultureInfo.InvariantCulture);
                var fullPath = Path.Join(gameDir, stamp + ext);
                for (var seq = 2; System.IO.File.Exists(fullPath); seq++)
                    fullPath = Path.Join(gameDir, $"{stamp} {seq:D3}{ext}");
                await System.IO.File.WriteAllBytesAsync(fullPath, bytes).ConfigureAwait(false);

                return Ok(new { saved = true });
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or FormatException)
            {
                Logger.LogWarning(ex, "Failed to save library screenshot for item {ItemId}", SanitizeForLog(itemId));
                return BadRequest("Could not save image data.");
            }
        }

        /// <summary>
        /// Saves a recorded gameplay clip (.webm / .mp4) directly into the configured ClipsFolder under a
        /// per-game subfolder so Jellyfin video libraries can index them.
        /// Path: POST /jellyemu/clip/{itemId}
        /// </summary>
        [HttpPost("/jellyemu/clip/{itemId}")]
        [Authorize]
        [RequestSizeLimit(256 * 1024 * 1024)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> PostLibraryClip(string itemId, IFormFile? file)
        {
            if (!IsValidId(itemId))
                return BadRequest("Invalid item ID.");

            var folder = Plugin.Instance?.Configuration?.ClipsFolder;
            if (string.IsNullOrWhiteSpace(folder))
                return NotFound("No clips folder is configured.");

            var item = LibraryManager.GetItemById(itemId);
            if (item == null)
                return NotFound();

            if (file == null || file.Length == 0)
                return BadRequest("Clip file is empty.");

            const long MaxClipBytes = 256L * 1024 * 1024;
            if (file.Length > MaxClipBytes)
                return BadRequest("Clip file exceeds maximum size.");

            var ext = Path.GetExtension(file.FileName ?? string.Empty).ToLowerInvariant();
            if (ext != ".webm" && ext != ".mp4")
            {
                var ct = (file.ContentType ?? string.Empty).ToLowerInvariant();
                ext = ct.Contains("mp4") ? ".mp4" : ".webm";
            }

            try
            {
                var safeName = GetSafeScreenshotName(item.Name, itemId);
                var root = Path.GetFullPath(folder);
                var gameDir = Path.GetFullPath(Path.Join(root, safeName));
                if (!gameDir.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.Ordinal))
                    return BadRequest("Invalid game name for clips folder.");

                Directory.CreateDirectory(gameDir);
                var stamp = DateTime.Now.ToString("yyyy-MM-dd HH-mm-ss", System.Globalization.CultureInfo.InvariantCulture);
                var fullPath = Path.Join(gameDir, stamp + ext);
                for (var seq = 2; System.IO.File.Exists(fullPath); seq++)
                    fullPath = Path.Join(gameDir, $"{stamp} {seq:D3}{ext}");

                await using (var fs = System.IO.File.Create(fullPath))
                {
                    await file.CopyToAsync(fs).ConfigureAwait(false);
                }

                return Ok(new { saved = true });
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                Logger.LogWarning(ex, "Failed to save gameplay clip for item {ItemId}", SanitizeForLog(itemId));
                return BadRequest("Could not save clip data.");
            }
        }

        private sealed record ClipUploadSession(string ItemId, string GameDir, string PartPath, string Ext, DateTime CreatedAt);
        private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, ClipUploadSession> _clipSessions = new();

        [HttpPost("/jellyemu/clip/{itemId}/start")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public IActionResult StartLibraryClipUpload(string itemId, [FromQuery] string? ext = "webm")
        {
            if (!IsValidId(itemId))
                return BadRequest("Invalid item ID.");

            var folder = Plugin.Instance?.Configuration?.ClipsFolder;
            if (string.IsNullOrWhiteSpace(folder))
                return NotFound("No clips folder is configured.");

            var item = LibraryManager.GetItemById(itemId);
            if (item == null)
                return NotFound();

            var cleanExt = string.Equals(ext, "mp4", StringComparison.OrdinalIgnoreCase) ? ".mp4" : ".webm";
            try
            {
                var safeName = GetSafeScreenshotName(item.Name, itemId);
                var root = Path.GetFullPath(folder);
                var gameDir = Path.GetFullPath(Path.Join(root, safeName));
                if (!gameDir.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.Ordinal))
                    return BadRequest("Invalid game name for clips folder.");

                Directory.CreateDirectory(gameDir);
                var uploadId = Guid.NewGuid().ToString("N");
                var partPath = Path.Join(gameDir, $".{uploadId}.part");
                System.IO.File.WriteAllBytes(partPath, Array.Empty<byte>());

                // Prune any orphaned sessions older than 2 hours
                var cutoff = DateTime.UtcNow.AddHours(-2);
                foreach (var kv in _clipSessions)
                {
                    if (kv.Value.CreatedAt < cutoff && _clipSessions.TryRemove(kv.Key, out var stale))
                    {
                        try { if (System.IO.File.Exists(stale.PartPath)) System.IO.File.Delete(stale.PartPath); } catch { }
                    }
                }

                _clipSessions[uploadId] = new ClipUploadSession(itemId, gameDir, partPath, cleanExt, DateTime.UtcNow);
                return Ok(new { uploadId });
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                Logger.LogWarning(ex, "Failed to start gameplay clip upload for item {ItemId}", SanitizeForLog(itemId));
                return BadRequest("Could not start clip upload.");
            }
        }

        [HttpPost("/jellyemu/clip/{itemId}/chunk/{uploadId}")]
        [Authorize]
        [RequestSizeLimit(64 * 1024 * 1024)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> AppendLibraryClipChunk(string itemId, string uploadId)
        {
            if (!_clipSessions.TryGetValue(uploadId, out var session) || !string.Equals(session.ItemId, itemId, StringComparison.Ordinal))
                return NotFound("Clip upload session not found.");

            const long MaxClipBytes = 512L * 1024 * 1024;
            try
            {
                if (System.IO.File.Exists(session.PartPath) && new FileInfo(session.PartPath).Length > MaxClipBytes)
                    return BadRequest("Clip exceeds maximum size.");

                await using var fs = new FileStream(session.PartPath, FileMode.Append, FileAccess.Write, FileShare.None, 65536, useAsync: true);
                await Request.Body.CopyToAsync(fs).ConfigureAwait(false);
                return Ok(new { received = true });
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                Logger.LogWarning(ex, "Failed to append clip chunk for item {ItemId}", SanitizeForLog(itemId));
                return BadRequest("Could not write clip chunk.");
            }
        }

        [HttpPost("/jellyemu/clip/{itemId}/finish/{uploadId}")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public IActionResult FinishLibraryClipUpload(string itemId, string uploadId)
        {
            if (!_clipSessions.TryRemove(uploadId, out var session) || !string.Equals(session.ItemId, itemId, StringComparison.Ordinal))
                return NotFound("Clip upload session not found.");

            try
            {
                if (!System.IO.File.Exists(session.PartPath) || new FileInfo(session.PartPath).Length == 0)
                {
                    try { if (System.IO.File.Exists(session.PartPath)) System.IO.File.Delete(session.PartPath); } catch { }
                    return BadRequest("Recorded clip is empty.");
                }

                var stamp = DateTime.Now.ToString("yyyy-MM-dd HH-mm-ss", System.Globalization.CultureInfo.InvariantCulture);
                var fullPath = Path.Join(session.GameDir, stamp + session.Ext);
                for (var seq = 2; System.IO.File.Exists(fullPath); seq++)
                    fullPath = Path.Join(session.GameDir, $"{stamp} {seq:D3}{session.Ext}");

                System.IO.File.Move(session.PartPath, fullPath);
                return Ok(new { saved = true });
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                Logger.LogWarning(ex, "Failed to finalize gameplay clip for item {ItemId}", SanitizeForLog(itemId));
                return BadRequest("Could not finalize clip.");
            }
        }

        [HttpPost("/jellyemu/clip/{itemId}/abort/{uploadId}")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        public IActionResult AbortLibraryClipUpload(string itemId, string uploadId)
        {
            if (_clipSessions.TryRemove(uploadId, out var session) && string.Equals(session.ItemId, itemId, StringComparison.Ordinal))
            {
                try { if (System.IO.File.Exists(session.PartPath)) System.IO.File.Delete(session.PartPath); } catch { }
            }
            return Ok(new { aborted = true });
        }

        /// <summary>
        /// Turns a game name into a filesystem-safe folder/file name, falling back to the
        /// item id when nothing safe remains.
        /// </summary>
        internal static string GetSafeScreenshotName(string? gameName, string itemId)
        {
            var safeName = string.Concat((gameName ?? string.Empty)
                .Split(Path.GetInvalidFileNameChars(), StringSplitOptions.RemoveEmptyEntries)).Trim();
            return safeName.Length == 0 || safeName.All(c => c == '.') ? itemId : safeName;
        }

        private sealed record DownloadTicket(string UserId, string ItemId, bool IsSram, int Slot);

        private string IssueDownloadTicket(string userId, string itemId, bool isSram, int slot)
        {
            var ticket = Guid.NewGuid().ToString("N");
            CacheService.Set(
                $"dlticket:{ticket}",
                new DownloadTicket(userId, itemId, isSram, slot),
                slidingExpiration: TimeSpan.FromMinutes(30));
            return ticket;
        }

        /// <summary>
        /// Downloads a save state or SRAM file using a user-scoped ticket issued by ListSaves/ListSrams.
        /// Path: GET /jellyemu/download/{ticket}
        /// </summary>
        [HttpGet("/jellyemu/download/{ticket}")]
        [AllowAnonymous]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public IActionResult DownloadByTicket(string ticket, [FromQuery] string? filename = null)
        {
            if (string.IsNullOrWhiteSpace(ticket) || !IsValidId(ticket))
                return NotFound();

            if (!CacheService.TryGetValue<DownloadTicket>($"dlticket:{ticket}", out var info) || info == null)
                return NotFound();

            var path = info.IsSram
                ? ResolveExistingSramPath(info.UserId, info.ItemId)
                : GetSavePath(info.UserId, info.ItemId, Math.Max(1, info.Slot));

            if (!System.IO.File.Exists(path))
                return NotFound();

            var defaultExt = info.IsSram ? "sav" : "state";
            var downloadName = info.IsSram ? Path.GetFileName(path) : $"{info.ItemId}.{defaultExt}";
            if (!string.IsNullOrWhiteSpace(filename))
            {
                var safeName = new string(Path.GetFileName(filename).Where(c => char.IsLetterOrDigit(c) || c is ' ' or '_' or '-' or '.').ToArray()).Trim();
                if (!string.IsNullOrWhiteSpace(safeName))
                    downloadName = safeName;
            }

            var stream = System.IO.File.OpenRead(path);
            return File(stream, "application/octet-stream", downloadName, enableRangeProcessing: true);
        }

        private static readonly HashSet<string> KnownRegions = new(StringComparer.OrdinalIgnoreCase)
        {
            "USA","Europe","Japan","World","Australia","Brazil","Canada","China",
            "France","Germany","Italy","Korea","Netherlands","Russia","Spain","Sweden",
            "Asia","Scandinavia","Unlicensed","Prototype","Demo","Sample"
        };

        private (string GameName, string Platform, string Region, bool HasArt) ResolveItemMetadata(string itemId, HashSet<string> knownRegions)
        {
            string gameName = itemId, platform = string.Empty, region = string.Empty;
            bool hasArt = false;

            try
            {
                var item = LibraryManager.GetItemById(itemId);
                if (item != null)
                {
                    gameName = item.Name;
                    hasArt   = item.HasImage(MediaBrowser.Model.Entities.ImageType.Primary);

                    var resolvedPlatform = ResolvePlatformTag(item);
                    if (!string.IsNullOrEmpty(resolvedPlatform) && !resolvedPlatform.Equals("Unknown", StringComparison.OrdinalIgnoreCase))
                    {
                        platform = resolvedPlatform;
                    }

                    if (item.Tags != null)
                    {
                        foreach (var tag in item.Tags)
                        {
                            if (tag.Equals("JellyEmu", StringComparison.OrdinalIgnoreCase) ||
                                tag.Equals("Game", StringComparison.OrdinalIgnoreCase) ||
                                tag.Equals("Unsupported", StringComparison.OrdinalIgnoreCase)) continue;

                            if (knownRegions.Contains(tag) && string.IsNullOrEmpty(region))
                            {
                                region = tag;
                            }
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                Logger.LogDebug(ex, "Failed to resolve item metadata for item {ItemId}", SanitizeForLog(itemId));
            }

            return (gameName, platform, region, hasArt);
        }

        /// <summary>
        /// Checks whether canonical SRAM exists without returning 404.
        /// Path: GET /jellyemu/sram/exists/{itemId}/{userId}
        /// </summary>
        [HttpGet("/jellyemu/sram/exists/{itemId}/{userId}")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public IActionResult GetSramExists(string itemId, string userId)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");
            if (!VerifyUser(userId)) return Forbid();

            var path = GetSramPath(userId, itemId, 1);
            if (!System.IO.File.Exists(path))
            {
                return Ok(new
                {
                    exists = false,
                    sizeBytes = (long?)null,
                    lastModified = (string?)null
                });
            }

            var fi = new FileInfo(path);
            return Ok(new
            {
                exists = true,
                sizeBytes = fi.Length,
                lastModified = fi.LastWriteTimeUtc.ToString("O")
            });
        }

        /// <summary>
        /// Returns all canonical SRAM saves for a user, enriched with library metadata.
        /// Path: GET /jellyemu/srams/{userId}
        /// </summary>
        [HttpGet("/jellyemu/srams/{userId}")]
        [Authorize]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        public IActionResult ListSrams(string userId)
        {
            if (!IsValidId(userId))
                return BadRequest("Invalid user ID.");
            if (!VerifyUser(userId)) return Forbid();

            var cacheKey = JellyEmuCacheKeys.UserSrams(userId);
            if (CacheService.TryGetValue<List<object>>(cacheKey, out var cachedList) && cachedList != null)
            {
                return Ok(cachedList);
            }

            var userDir = GetSafeUserSavesDir(userId);
            if (!Directory.Exists(userDir))
            {
                var empty = new List<object>();
                CacheService.Set(cacheKey, empty, slidingExpiration: TimeSpan.FromMinutes(30));
                return Ok(empty);
            }

            var results = new List<object>();
            var seenItemIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            // Scan jellyemu-saves/{userId}/{itemId}/*.sav
            foreach (var subDir in Directory.GetDirectories(userDir))
            {
                var dirName = Path.GetFileName(subDir);
                if (dirName.StartsWith("slot", StringComparison.OrdinalIgnoreCase) || !IsValidId(dirName))
                    continue;

                var sramFile = Directory.EnumerateFiles(subDir)
                    .Where(f => f.EndsWith(".sav", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".srm", StringComparison.OrdinalIgnoreCase))
                    .OrderByDescending(System.IO.File.GetLastWriteTimeUtc)
                    .ThenBy(f => f, StringComparer.OrdinalIgnoreCase)
                    .FirstOrDefault();
                if (string.IsNullOrEmpty(sramFile)) continue;

                seenItemIds.Add(dirName);
                var fi = new System.IO.FileInfo(sramFile);
                var (gameName, platform, region, hasArt) = ResolveItemMetadata(dirName, KnownRegions);

                results.Add(new
                {
                    itemId       = dirName,
                    gameName,
                    platform,
                    region,
                    sizeBytes    = fi.Length,
                    lastModified = fi.LastWriteTimeUtc.ToString("o"),
                    hasArt,
                    filename     = Path.GetFileName(sramFile),
                    downloadUrl  = ToAppUrl($"jellyemu/download/{IssueDownloadTicket(userId, dirName, isSram: true, 1)}"),
                });
            }

            // Include any legacy slot1/*.sav not yet in jellyemu-saves/{userId}/{itemId}/
            var legacyDir = Path.Combine(userDir, "slot1");
            if (Directory.Exists(legacyDir))
            {
                foreach (var sramFile in Directory.GetFiles(legacyDir, "*.sav"))
                {
                    var itemId = Path.GetFileNameWithoutExtension(sramFile);
                    if (!IsValidId(itemId) || seenItemIds.Contains(itemId)) continue;

                    var fi = new System.IO.FileInfo(sramFile);
                    var (gameName, platform, region, hasArt) = ResolveItemMetadata(itemId, KnownRegions);

                    results.Add(new
                    {
                        itemId,
                        gameName,
                        platform,
                        region,
                        sizeBytes    = fi.Length,
                        lastModified = fi.LastWriteTimeUtc.ToString("o"),
                        hasArt,
                        filename     = Path.GetFileName(sramFile),
                        downloadUrl  = ToAppUrl($"jellyemu/download/{IssueDownloadTicket(userId, itemId, isSram: true, 1)}"),
                    });
                }
            }

            results.Sort((a, b) =>
            {
                var aDate = (string)a.GetType().GetProperty("lastModified")!.GetValue(a)!;
                var bDate = (string)b.GetType().GetProperty("lastModified")!.GetValue(b)!;
                return string.Compare(bDate, aDate, StringComparison.Ordinal);
            });

            CacheService.Set(cacheKey, results, slidingExpiration: TimeSpan.FromMinutes(30));
            return Ok(results);
        }

        /// <summary>
        /// Returns 200 if canonical SRAM data exists for the given user/item, 404 otherwise.
        /// Path: HEAD /jellyemu/sram/{itemId}/{userId}
        /// Path: HEAD /jellyemu/sram/{itemId}/{userId}/{slot}
        /// </summary>
        [HttpHead("/jellyemu/sram/{itemId}/{userId}")]
        [HttpHead("/jellyemu/sram/{itemId}/{userId}/{slotRoute:int}")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public IActionResult HeadSram(string itemId, string userId, [FromQuery] int? slot, [FromRoute] int? slotRoute = null)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");
            if (!VerifyUser(userId)) return Forbid();

            var path = GetSramPath(userId, itemId, 1);

            if (System.IO.File.Exists(path))
            {
                var fi = new FileInfo(path);
                Response.Headers["last-modified"] = fi.LastWriteTimeUtc.ToString("R");
                Response.Headers["accept-ranges"] = "bytes";
                Response.ContentLength = fi.Length;
                return Ok();
            }

            return NotFound();
        }

        /// <summary>
        /// Downloads the canonical binary SRAM data for a given user/item.
        /// Path: GET /jellyemu/sram/{itemId}/{userId}
        /// Path: GET /jellyemu/sram/{itemId}/{userId}/{slot}
        /// </summary>
        [HttpGet("/jellyemu/sram/{itemId}/{userId}")]
        [HttpGet("/jellyemu/sram/{itemId}/{userId}/{slotRoute:int}")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public IActionResult GetSram(string itemId, string userId, [FromQuery] int? slot, [FromRoute] int? slotRoute = null, [FromQuery] string? filename = null)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");
            if (!VerifyUser(userId)) return Forbid();

            const int slotNum = 1;
            var path = ResolveExistingSramPath(userId, itemId);
            var downloadName = System.IO.File.Exists(path) ? Path.GetFileName(path) : $"{itemId}.sav";
            if (!string.IsNullOrWhiteSpace(filename))
            {
                var safeName = new string(Path.GetFileName(filename).Where(c => char.IsLetterOrDigit(c) || c is ' ' or '_' or '-' or '.').ToArray()).Trim();
                if (!string.IsNullOrWhiteSpace(safeName))
                    downloadName = safeName;
            }

            var cacheKey = JellyEmuCacheKeys.Sram(itemId, userId, slotNum);
            if (CacheService.TryGetValue<byte[]>(cacheKey, out var cachedBytes) && cachedBytes != null)
            {
                Logger.LogInformation("[JellyEmu] Pipeline: Serving SRAM from cache for item {ItemId} user {UserId} ({Bytes} bytes)",
                    SanitizeForLog(itemId), SanitizeForLog(userId), cachedBytes.Length);
                return File(cachedBytes, "application/octet-stream", downloadName, enableRangeProcessing: true);
            }

            if (!System.IO.File.Exists(path))
            {
                Logger.LogInformation("[JellyEmu] No SRAM found for item {ItemId} user {UserId}",
                    SanitizeForLog(itemId), SanitizeForLog(userId));
                return NotFound();
            }

            var fileInfo = new System.IO.FileInfo(path);
            Logger.LogInformation("[JellyEmu] Pipeline: Serving SRAM for item {ItemId} user {UserId} ({Bytes} bytes)",
                SanitizeForLog(itemId), SanitizeForLog(userId), fileInfo.Length);

            if (CacheService.ShouldCacheBinary(fileInfo.Length))
            {
                var bytes = System.IO.File.ReadAllBytes(path);
                CacheService.Set(cacheKey, bytes, slidingExpiration: TimeSpan.FromMinutes(60));
                return File(bytes, "application/octet-stream", downloadName, enableRangeProcessing: true);
            }

            var stream = System.IO.File.OpenRead(path);
            return File(stream, "application/octet-stream", downloadName, enableRangeProcessing: true);
        }

        /// <summary>
        /// Uploads and stores canonical binary SRAM data for a given user/item (1 per title).
        /// Path: POST /jellyemu/sram/{itemId}/{userId}
        /// Path: POST /jellyemu/sram/{itemId}/{userId}/{slot}
        /// Body: Raw binary SRAM data.
        /// </summary>
        [HttpPost("/jellyemu/sram/{itemId}/{userId}")]
        [HttpPost("/jellyemu/sram/{itemId}/{userId}/{slotRoute:int}")]
        [Authorize]
        [DisableRequestSizeLimit]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        public async Task<IActionResult> PostSram(string itemId, string userId, [FromQuery] int? slot, [FromRoute] int? slotRoute = null)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");

            if (!VerifyUser(userId)) return Forbid();
            if (Request.ContentLength is 0)
                return BadRequest("Empty SRAM body.");

            const int slotNum = 1;
            var path = BuildSramFilePath(userId, itemId, createDir: true);
            var tempPath = $"{path}.{Guid.NewGuid():N}.tmp";

            try
            {
                using (var fs = System.IO.File.Create(tempPath))
                    await Request.Body.CopyToAsync(fs, HttpContext.RequestAborted);

                var writtenFile = new System.IO.FileInfo(tempPath);
                if (writtenFile.Length < 8)
                {
                    Logger.LogWarning("SRAM too small.");
                    TryDeleteFile(tempPath);
                    return BadRequest("SRAM was empty or corrupt.");
                }

                var pathLock = GetPathLock(path);
                await pathLock.WaitAsync(HttpContext.RequestAborted).ConfigureAwait(false);
                try
                {
                    Logger.LogInformation("[JellyEmu] Pipeline: Saved SRAM for item {ItemId} user {UserId} ({Bytes} bytes)",
                        SanitizeForLog(itemId), SanitizeForLog(userId), writtenFile.Length);
                    System.IO.File.Move(tempPath, path, overwrite: true);

                    // Ensure only 1 canonical SRAM file exists per (userId, itemId)
                    var itemDir = Path.GetDirectoryName(path);
                    if (!string.IsNullOrEmpty(itemDir) && Directory.Exists(itemDir))
                    {
                        foreach (var oldSav in Directory.GetFiles(itemDir, "*.sav"))
                        {
                            if (!string.Equals(oldSav, path, StringComparison.OrdinalIgnoreCase))
                            {
                                try { System.IO.File.Delete(oldSav); } catch { }
                            }
                        }
                    }
                    var legacyPath = GetSafeSaveFilePath(userId, itemId, 1, "sav");
                    if (!string.Equals(legacyPath, path, StringComparison.OrdinalIgnoreCase) && System.IO.File.Exists(legacyPath))
                    {
                        try { System.IO.File.Delete(legacyPath); } catch { }
                    }

                    var sramCacheKey = JellyEmuCacheKeys.Sram(itemId, userId, slotNum);
                    if (CacheService.ShouldCacheBinary(writtenFile.Length))
                    {
                        var cachedBytes = await System.IO.File.ReadAllBytesAsync(path, HttpContext.RequestAborted).ConfigureAwait(false);
                        CacheService.Set(sramCacheKey, cachedBytes, slidingExpiration: TimeSpan.FromMinutes(60));
                    }
                    else
                    {
                        CacheService.Evict(sramCacheKey);
                    }
                }
                finally
                {
                    pathLock.Release();
                }
                CacheService.Evict(JellyEmuCacheKeys.SaveSlots(itemId, userId));
                CacheService.Evict(JellyEmuCacheKeys.UserSrams(userId));
            }
            catch (OperationCanceledException) when (HttpContext.RequestAborted.IsCancellationRequested)
            {
                TryDeleteFile(tempPath);
                return StatusCode(499);
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] Failed to write SRAM for item {ItemId} user {UserId}",
                    SanitizeForLog(itemId), SanitizeForLog(userId));
                TryDeleteFile(tempPath);
                throw;
            }
            return Ok();
        }

        /// <summary>
        /// Deletes canonical SRAM data. Only the authenticated owner may delete their own SRAM.
        /// Path: DELETE /jellyemu/sram/{itemId}/{userId}
        /// Path: DELETE /jellyemu/sram/{itemId}/{userId}/{slot}
        /// </summary>
        [HttpDelete("/jellyemu/sram/{itemId}/{userId}")]
        [HttpDelete("/jellyemu/sram/{itemId}/{userId}/{slotRoute:int}")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status204NoContent)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public IActionResult DeleteSram(string itemId, string userId, [FromQuery] int? slot, [FromRoute] int? slotRoute = null)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");

            if (!VerifyUser(userId))
            {
                Logger.LogWarning("[JellyEmu] Unauthorized SRAM delete attempt.");
                return Forbid();
            }

            const int slotNum = 1;
            var itemDir = GetSafeSramItemDir(userId, itemId, create: false);
            var legacyPath = GetSafeSaveFilePath(userId, itemId, 1, "sav");
            var hasNew = Directory.Exists(itemDir) && Directory.GetFiles(itemDir, "*.sav").Length > 0;
            var hasLegacy = System.IO.File.Exists(legacyPath);

            if (!hasNew && !hasLegacy)
            {
                Logger.LogInformation("[JellyEmu] Cannot delete: No SRAM found for item {ItemId} user {UserId}",
                    SanitizeForLog(itemId), SanitizeForLog(userId));
                return NotFound();
            }

            try
            {
                if (Directory.Exists(itemDir))
                {
                    foreach (var sav in Directory.GetFiles(itemDir, "*.sav"))
                        System.IO.File.Delete(sav);
                }
                if (hasLegacy)
                    System.IO.File.Delete(legacyPath);
                CacheService.Evict(JellyEmuCacheKeys.Sram(itemId, userId, slotNum));
                CacheService.Evict(JellyEmuCacheKeys.SaveSlots(itemId, userId));
                CacheService.Evict(JellyEmuCacheKeys.UserSrams(userId));

                Logger.LogInformation("[JellyEmu] Successfully deleted SRAM for item {ItemId} user {UserId}",
                    SanitizeForLog(itemId), SanitizeForLog(userId));
                return NoContent();
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] Failed to delete SRAM file for item {ItemId} user {UserId}",
                    SanitizeForLog(itemId), SanitizeForLog(userId));
                return StatusCode(StatusCodes.Status500InternalServerError);
            }
        }

        private JellyEmuSaveShareService GetShareService()
        {
            return HttpContext?.RequestServices?.GetService(typeof(JellyEmuSaveShareService)) as JellyEmuSaveShareService
                ?? new JellyEmuSaveShareService(AppPaths);
        }

        [HttpGet("/jellyemu/save/share/{itemId}/{userId}/{slot:int}")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        public IActionResult GetSaveShareStatus(string itemId, string userId, int slot)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");
            if (!VerifyUser(userId))
                return Forbid();

            var slotNum = Math.Max(1, slot);
            Response.Headers["Cache-Control"] = "no-store, no-cache, must-revalidate";
            var rec = GetShareService().GetShareForSlot(userId, itemId, slotNum);
            if (rec == null)
            {
                return Ok(new { active = false });
            }

            return Ok(new
            {
                active = true,
                token = rec.Id,
                shareUrl = ToAppUrl($"jellyemu/save/shared/{rec.Id}"),
                createdAt = rec.CreatedAt.ToString("O")
            });
        }

        [HttpPost("/jellyemu/save/share/{itemId}/{userId}/{slot:int}")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public IActionResult CreateSaveShare(string itemId, string userId, int slot)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");
            if (!VerifyUser(userId))
                return Forbid();

            var slotNum = Math.Max(1, slot);
            var savePath = GetSavePath(userId, itemId, slotNum);
            if (!System.IO.File.Exists(savePath))
                return NotFound("Save state file not found for this slot.");

            var item = LibraryManager.GetItemById(itemId);
            var gameName = item?.Name ?? itemId;
            var platform = item != null ? ResolvePlatformTag(item) : string.Empty;

            var rec = GetShareService().CreateOrGetShare(userId, itemId, slotNum, gameName, platform);
            Logger.LogInformation("[JellyEmu] Created public save share for item {ItemId} user {UserId} slot {Slot}",
                SanitizeForLog(itemId), SanitizeForLog(userId), slotNum);

            return Ok(new
            {
                active = true,
                token = rec.Id,
                shareUrl = ToAppUrl($"jellyemu/save/shared/{rec.Id}"),
                createdAt = rec.CreatedAt.ToString("O")
            });
        }

        [HttpDelete("/jellyemu/save/share/{itemId}/{userId}/{slot:int}")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        public IActionResult RevokeSaveShare(string itemId, string userId, int slot)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");
            if (!VerifyUser(userId))
                return Forbid();

            var slotNum = Math.Max(1, slot);
            GetShareService().RevokeShare(userId, itemId, slotNum);
            Logger.LogInformation("[JellyEmu] Revoked public save share for item {ItemId} user {UserId} slot {Slot}",
                SanitizeForLog(itemId), SanitizeForLog(userId), slotNum);

            return Ok(new { active = false });
        }

        [HttpGet("/jellyemu/save/shared/{token}")]
        [AllowAnonymous]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public IActionResult DownloadSharedSave(string token)
        {
            Response.Headers["Cache-Control"] = "no-store, no-cache, must-revalidate";

            if (string.IsNullOrWhiteSpace(token) || token.Length > 64)
                return NotFound();

            var rec = GetShareService().GetActiveShareByToken(token);
            if (rec == null)
                return NotFound();

            var savePath = GetSavePath(rec.UserId, rec.ItemId, rec.Slot);
            if (!System.IO.File.Exists(savePath))
                return NotFound();

            var safeGame = string.IsNullOrWhiteSpace(rec.GameName) ? rec.ItemId : rec.GameName;
            foreach (var c in Path.GetInvalidFileNameChars())
            {
                safeGame = safeGame.Replace(c, '_');
            }

            var bytes = System.IO.File.ReadAllBytes(savePath);
            Response.Headers["Content-Disposition"] = $"attachment; filename=\"{safeGame}_slot{rec.Slot}.state\"";
            return File(bytes, "application/octet-stream");
        }

        [HttpGet("/jellyemu/save/shared/{token}/info")]
        [AllowAnonymous]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public IActionResult GetSharedSaveInfo(string token)
        {
            Response.Headers["Cache-Control"] = "no-store, no-cache, must-revalidate";

            if (string.IsNullOrWhiteSpace(token) || token.Length > 64)
                return NotFound();

            var rec = GetShareService().GetActiveShareByToken(token);
            if (rec == null)
                return NotFound();

            var savePath = GetSavePath(rec.UserId, rec.ItemId, rec.Slot);
            if (!System.IO.File.Exists(savePath))
                return NotFound();

            var info = new FileInfo(savePath);
            return Ok(new
            {
                token = rec.Id,
                gameName = rec.GameName,
                platform = rec.Platform,
                slot = rec.Slot,
                sizeBytes = info.Length,
                createdAt = rec.CreatedAt.ToString("O")
            });
        }
    }
}
