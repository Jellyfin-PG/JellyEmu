using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using JellyEmu.Services;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace JellyEmu.Controllers
{
    /// <summary>
    /// Serves RetroKit core binaries, WASM runtimes, and engine assets from JellyEmu's local data directory,
    /// caching upstream assets automatically on first request.
    /// Route: /jellyemu/data/{category}/{**filename}
    /// </summary>
    public class JellyEmuDataController : JellyEmuBaseController
    {
        private const string RetroKitCoresReleaseBase = CoreReleaseUpdater.ReleaseBase;
        private static readonly SemaphoreSlim _gamecubeExtractLock = new(1, 1);

        private static readonly HashSet<string> AllowedCategories = new(StringComparer.OrdinalIgnoreCase)
        {
            "cores", "play", "gamecube", "dolphin", "pico8", "love", "ruffle", "assets", "shaders"
        };

        private static readonly Dictionary<string, string[]> UpstreamCdns = new(StringComparer.OrdinalIgnoreCase)
        {
            ["cores"] = new[]
            {
                RetroKitCoresReleaseBase,
                "https://web.libretro.com/"
            },
            ["play"] = new[]
            {
                RetroKitCoresReleaseBase,
                "https://playjs.purei.org/"
            },
            ["love"] = new[] { "https://cdn.jsdelivr.net/gh/2dengine/love.js@main/11.5/" },
            ["ruffle"] = new[] { "https://unpkg.com/@ruffle-rs/ruffle/" }
        };

        public JellyEmuDataController(
            ILibraryManager libraryManager,
            IApplicationPaths appPaths,
            ILogger<JellyEmuDataController> logger,
            JellyEmuEjsManager ejsManager,
            JellyEmuSessionService sessionService,
            IHttpClientFactory httpClientFactory)
            : base(libraryManager, appPaths, logger, ejsManager, sessionService, httpClientFactory)
        {
            EnsureDataDirectories();
        }

        private string DataRoot => Path.Combine(AppPaths.DataPath, "jellyemu-data");

        private CoreReleaseUpdater CoreUpdates => new(DataRoot, () => HttpClientFactory.CreateClient("JellyEmuData"));

        [HttpGet("/jellyemu/data-v4/rev/{coreId}/{revision}/{category}/{**filename}")]
        [HttpHead("/jellyemu/data-v4/rev/{coreId}/{revision}/{category}/{**filename}")]
        public IActionResult GetVersionedCoreAsset(string coreId, string revision, string category, string filename)
        {
            if (!CoreReleaseUpdater.IsCoreId(coreId) || !CoreReleaseUpdater.IsChecksum(revision)
                || string.IsNullOrWhiteSpace(filename) || filename.Contains("..", StringComparison.Ordinal)
                || !category.Equals(CoreReleaseUpdater.Describe(CoreReleaseUpdater.Normalize(coreId)).Category, StringComparison.OrdinalIgnoreCase))
            {
                return BadRequest();
            }

            var root = Path.GetFullPath(CoreUpdates.RevisionRoot(coreId, revision.ToLowerInvariant()));
            var path = Path.GetFullPath(Path.Combine(root, filename.Replace('\\', '/').TrimStart('/')));
            if (!path.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !System.IO.File.Exists(path))
            {
                return NotFound();
            }

            // Versioned JS, Wasm and worker URLs always refer to one installed
            // release. Never fetch a missing partner from the moving tag here.
            return ServeLocalFile(path);
        }

        private void EnsureDataDirectories()
        {
            try
            {
                if (!Directory.Exists(DataRoot))
                {
                    Directory.CreateDirectory(DataRoot);
                }

                foreach (var category in AllowedCategories)
                {
                    var catDir = Path.Combine(DataRoot, category);
                    if (!Directory.Exists(catDir))
                    {
                        Directory.CreateDirectory(catDir);
                    }
                }
            }
            catch (Exception ex)
            {
                Logger.LogWarning(ex, "[JellyEmu] Failed to pre-create jellyemu-data directories.");
            }
        }

        /// <summary>
        /// Serves an engine runtime file or WASM core from the local JellyEmu data directory.
        /// If the file is not yet cached locally, it is fetched from upstream CDN, saved into
        /// {DataPath}/jellyemu-data/{category}/{filename}, and streamed to the client.
        /// </summary>
        [HttpGet("/jellyemu/data/{category}/{**filename}")]
        [HttpGet("/jellyemu/data-v{version:int:min(2)}/{category}/{**filename}")]
        [HttpHead("/jellyemu/data/{category}/{**filename}")]
        [HttpHead("/jellyemu/data-v{version:int:min(2)}/{category}/{**filename}")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> GetDataAsset(string category, string filename, [FromRoute] int? version = null)
        {
            if (string.IsNullOrWhiteSpace(category) || string.IsNullOrWhiteSpace(filename) || !AllowedCategories.Contains(category))
            {
                return BadRequest("Invalid data category or filename.");
            }

            var cleanCategory = category.ToLowerInvariant();
            var diskCategory = cleanCategory == "dolphin" ? "gamecube" : cleanCategory;
            var normalizedFilename = filename.Replace('\\', '/').TrimStart('/');
            if (normalizedFilename.Contains("..", StringComparison.Ordinal))
            {
                return BadRequest("Invalid path.");
            }

            var categoryRoot = Path.GetFullPath(Path.Combine(DataRoot, diskCategory));
            var localPath = Path.GetFullPath(Path.Combine(categoryRoot, normalizedFilename));

            if (!localPath.StartsWith(categoryRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            {
                return BadRequest("Invalid path traversal.");
            }

            // 1. Check primary jellyemu-data folder
            if (System.IO.File.Exists(localPath))
            {
                return ServeLocalFile(localPath);
            }

            // 2. Check legacy PICO-8 managed folder so existing downloads work immediately
            if (cleanCategory == "pico8")
            {
                var legacyPicoDir = Path.Combine(AppPaths.DataPath, "jellyemu-pico8");
                var directPicoPath = Path.Combine(legacyPicoDir, normalizedFilename);
                if (System.IO.File.Exists(directPicoPath))
                {
                    return ServeLocalFile(directPicoPath);
                }

                if (normalizedFilename.Equals("pico8.js", StringComparison.OrdinalIgnoreCase))
                {
                    var fallbackRuntimePath = Path.Combine(legacyPicoDir, "runtime.js");
                    if (System.IO.File.Exists(fallbackRuntimePath))
                    {
                        return ServeLocalFile(fallbackRuntimePath);
                    }
                }
            }

            // 3. GameCube (Dolphin WebGPU): fetch dolphin.* directly or extract gamecube-webgpu-assets.zip from cores-latest
            if (diskCategory == "gamecube")
            {
                var fetched = await EnsureGameCubeAssetAsync(categoryRoot, normalizedFilename, localPath).ConfigureAwait(false);
                if (fetched && System.IO.File.Exists(localPath))
                {
                    return ServeLocalFile(localPath);
                }
                return NotFound();
            }

            // 4. Fetch from upstream CDN(s) and cache locally into jellyemu-data
            if (UpstreamCdns.TryGetValue(cleanCategory, out var cdnBases))
            {
                foreach (var cdnBase in cdnBases)
                {
                    var upstreamUrl = cdnBase + normalizedFilename;
                    try
                    {
                        var client = HttpClientFactory.CreateClient("JellyEmuData");
                        client.Timeout = TimeSpan.FromMinutes(3);

                        using var resp = await client.GetAsync(upstreamUrl, HttpCompletionOption.ResponseHeadersRead);
                        if (resp.IsSuccessStatusCode)
                        {
                            var bytes = await resp.Content.ReadAsByteArrayAsync();
                            Directory.CreateDirectory(Path.GetDirectoryName(localPath)!);
                            await System.IO.File.WriteAllBytesAsync(localPath, bytes);
                            Logger.LogInformation("[JellyEmu] Cached RetroKit asset: {Category}/{Filename} ({Bytes} bytes) from {Source}",
                                cleanCategory, SanitizeForLog(normalizedFilename), bytes.Length, cdnBase);

                            return ServeBytes(bytes, normalizedFilename);
                        }
                    }
                    catch (Exception ex)
                    {
                        Logger.LogWarning(ex, "[JellyEmu] Failed to fetch upstream asset from {Url}", upstreamUrl);
                    }
                }
            }

            return NotFound();
        }

        private IActionResult ServeLocalFile(string filePath)
        {
            ApplyCrossOriginIsolationHeaders();
            Response.Headers["Cross-Origin-Resource-Policy"] = "cross-origin";
            Response.Headers["Access-Control-Allow-Origin"] = "*";
            Response.Headers["Cache-Control"] = "private, max-age=300";
            Response.Headers["CDN-Cache-Control"] = "no-store";

            var contentType = GetMimeType(filePath);
            if (HttpMethods.IsHead(Request.Method))
            {
                var fileInfo = new FileInfo(filePath);
                Response.ContentLength = fileInfo.Length;
                Response.ContentType = contentType;
                return Ok();
            }

            return PhysicalFile(filePath, contentType, enableRangeProcessing: true);
        }

        /// <summary>
        /// Returns the MD5 hash of the locally cached core .wasm binary so users/debug overlays
        /// can verify which core build is active.
        /// Path: GET /jellyemu/data/cores/{coreId}/hash
        /// </summary>
        [HttpGet("/jellyemu/data/cores/{coreId}/hash")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public async Task<IActionResult> GetCoreHash(string coreId)
        {
            if (string.IsNullOrWhiteSpace(coreId) || !System.Text.RegularExpressions.Regex.IsMatch(coreId, @"^[a-zA-Z0-9_-]{1,64}$"))
            {
                return BadRequest("Invalid core identifier.");
            }

            var cleanCore = CoreReleaseUpdater.Normalize(coreId);
            var wasmPath = CoreUpdates.ActiveWasm(cleanCore) ?? GetCoreWasmPath(cleanCore);
            if (!System.IO.File.Exists(wasmPath))
            {
                return Ok(new { coreId = cleanCore, fileName = Path.GetFileName(wasmPath), md5 = (string?)null, sizeBytes = 0L });
            }

            var md5 = await CoreReleaseUpdater.HashAsync(wasmPath, HttpContext.RequestAborted).ConfigureAwait(false);
            return Ok(new { coreId = cleanCore, fileName = Path.GetFileName(wasmPath), md5, sizeBytes = new FileInfo(wasmPath).Length });
        }

        /// <summary>
        /// Checks GitHub cores-latest for a newer .md5 hash of the requested core's .wasm binary.
        /// On a mismatch, verifies and installs the full bundle before switching the active revision.
        /// Path: POST /jellyemu/data/cores/{coreId}/sync
        /// </summary>
        [HttpPost("/jellyemu/data/cores/{coreId}/sync")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public async Task<IActionResult> SyncLatestCore(string coreId)
        {
            if (string.IsNullOrWhiteSpace(coreId) || !System.Text.RegularExpressions.Regex.IsMatch(coreId, @"^[a-zA-Z0-9_-]{1,64}$"))
            {
                return BadRequest("Invalid core identifier.");
            }

            var cleanCore = CoreReleaseUpdater.Normalize(coreId);
            try
            {
                var result = await CoreUpdates.CheckAsync(cleanCore, GetCoreWasmPath(cleanCore), HttpContext.RequestAborted).ConfigureAwait(false);
                if (result.Updated)
                {
                    Logger.LogInformation("[JellyEmu] Installed GitHub core {CoreId} revision {Revision} (previous MD5 {LocalMd5}).",
                        cleanCore, result.Revision, result.LocalMd5);
                }

                return Ok(CoreSyncResponse(result));
            }
            catch (Exception ex) when (ex is HttpRequestException or IOException or InvalidDataException or OperationCanceledException)
            {
                Logger.LogWarning(ex, "[JellyEmu] Core update skipped for {CoreId}; keeping the local build.", cleanCore);
                return Ok(CoreSyncResponse(new CoreReleaseUpdater.Result(cleanCore, false, null, null, CoreUpdates.ActiveRevision(cleanCore))));
            }
        }

        private static object CoreSyncResponse(CoreReleaseUpdater.Result result) => new
        {
            coreId = result.CoreId,
            updated = result.Updated,
            localMd5 = result.LocalMd5,
            remoteMd5 = result.RemoteMd5,
            revision = result.Revision,
            throttled = result.Throttled
        };

        private string GetCoreWasmPath(string cleanCore)
        {
            var wasmPath = cleanCore switch
            {
                "play" => Path.Combine(DataRoot, "play", "Play.wasm"),
                "dolphin" or "gamecube" => Path.Combine(DataRoot, "gamecube", "web", "dolphin.wasm"),
                _ => Path.Combine(DataRoot, "cores", $"{cleanCore}_libretro.wasm")
            };

            if (cleanCore == "play" && !System.IO.File.Exists(wasmPath))
            {
                var legacyPlayWasm = Path.Combine(AppPaths.DataPath, "jellyemu-play", "Play.wasm");
                if (System.IO.File.Exists(legacyPlayWasm))
                    return legacyPlayWasm;
            }

            return wasmPath;
        }

        /// <summary>
        /// Clears cached core files from the local JellyEmu data directory so they re-download on next launch.
        /// </summary>
        [HttpDelete("/jellyemu/data/cores/{coreId}")]
        [Authorize]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public IActionResult DeleteCachedCore(string coreId)
        {
            if (string.IsNullOrWhiteSpace(coreId) || !System.Text.RegularExpressions.Regex.IsMatch(coreId, @"^[a-zA-Z0-9_-]{1,64}$"))
            {
                return BadRequest("Invalid core identifier.");
            }

            var cleanCore = coreId.ToLowerInvariant();
            var deleted = DeleteCachedCoreFiles(cleanCore);
            var revisions = Path.Combine(DataRoot, "core-revisions", CoreReleaseUpdater.Normalize(cleanCore));
            if (Directory.Exists(revisions))
            {
                try
                {
                    var files = Directory.GetFiles(revisions, "*", SearchOption.AllDirectories).Length;
                    Directory.Delete(revisions, recursive: true);
                    deleted += files;
                }
                catch (IOException ex)
                {
                    Logger.LogWarning(ex, "[JellyEmu] Could not fully clear revision cache for {CoreId}.", cleanCore);
                }
            }
            Logger.LogInformation("[JellyEmu] Cleared {Count} cached core file(s) for {CoreId}", deleted, cleanCore);
            return Ok(new { deleted, core = cleanCore });
        }

        private int DeleteCachedCoreFiles(string cleanCore)
        {
            var deleted = 0;

            if (cleanCore is "dolphin" or "gamecube")
            {
                var gcDir = Path.Combine(DataRoot, "gamecube");
                if (Directory.Exists(gcDir))
                {
                    try
                    {
                        deleted = Directory.GetFiles(gcDir, "*", SearchOption.AllDirectories).Length;
                        Directory.Delete(gcDir, recursive: true);
                        Directory.CreateDirectory(gcDir);
                    }
                    catch { }
                }
                return deleted;
            }

            if (cleanCore is "play" or "pico8" or "love" or "ruffle")
            {
                var dir = Path.Combine(DataRoot, cleanCore);
                if (Directory.Exists(dir))
                {
                    foreach (var file in Directory.GetFiles(dir))
                    {
                        try
                        {
                            System.IO.File.Delete(file);
                            deleted++;
                        }
                        catch { }
                    }
                }
            }
            else
            {
                var coresDir = Path.Combine(DataRoot, "cores");
                if (Directory.Exists(coresDir))
                {
                    var candidates = new List<string>
                    {
                        $"{cleanCore}_libretro.js",
                        $"{cleanCore}_libretro.wasm",
                        $"{cleanCore}_libretro.worker.js",
                        $"{cleanCore}_libretro.data"
                    };
                    if (cleanCore == "ppsspp")
                    {
                        candidates.Add("ppsspp-assets.zip");
                    }

                    foreach (var name in candidates)
                    {
                        var path = Path.Combine(coresDir, name);
                        if (System.IO.File.Exists(path))
                        {
                            try
                            {
                                System.IO.File.Delete(path);
                                deleted++;
                            }
                            catch { }
                        }
                    }
                }
            }

            return deleted;
        }

        private async Task<bool> EnsureGameCubeAssetAsync(string gamecubeRoot, string normalizedFilename, string localPath)
        {
            var isCoreBinary = normalizedFilename.Equals("web/dolphin.js", StringComparison.OrdinalIgnoreCase)
                || normalizedFilename.Equals("web/dolphin.wasm", StringComparison.OrdinalIgnoreCase)
                || normalizedFilename.Equals("web/dolphin.worker.js", StringComparison.OrdinalIgnoreCase);

            if (isCoreBinary)
            {
                var releaseAssetName = Path.GetFileName(normalizedFilename);
                var upstreamUrl = RetroKitCoresReleaseBase + releaseAssetName;
                try
                {
                    var client = HttpClientFactory.CreateClient("JellyEmuData");
                    client.Timeout = TimeSpan.FromMinutes(3);
                    using var resp = await client.GetAsync(upstreamUrl, HttpCompletionOption.ResponseHeadersRead).ConfigureAwait(false);
                    if (resp.IsSuccessStatusCode)
                    {
                        var bytes = await resp.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
                        Directory.CreateDirectory(Path.GetDirectoryName(localPath)!);
                        await System.IO.File.WriteAllBytesAsync(localPath, bytes).ConfigureAwait(false);
                        Logger.LogInformation("[JellyEmu] Cached GameCube core binary: {Filename} ({Bytes} bytes)",
                            SanitizeForLog(normalizedFilename), bytes.Length);
                        return true;
                    }
                }
                catch (Exception ex)
                {
                    Logger.LogWarning(ex, "[JellyEmu] Failed to fetch GameCube core binary from {Url}", upstreamUrl);
                }
                return false;
            }

            await _gamecubeExtractLock.WaitAsync().ConfigureAwait(false);
            try
            {
                if (System.IO.File.Exists(localPath))
                    return true;

                var zipUrl = RetroKitCoresReleaseBase + "gamecube-webgpu-assets.zip";
                var client = HttpClientFactory.CreateClient("JellyEmuData");
                client.Timeout = TimeSpan.FromMinutes(3);
                using var resp = await client.GetAsync(zipUrl, HttpCompletionOption.ResponseHeadersRead).ConfigureAwait(false);
                if (!resp.IsSuccessStatusCode)
                {
                    Logger.LogWarning("[JellyEmu] Failed to download gamecube-webgpu-assets.zip ({Status})", (int)resp.StatusCode);
                    return false;
                }

                await using var stream = await resp.Content.ReadAsStreamAsync().ConfigureAwait(false);
                using var archive = new ZipArchive(stream, ZipArchiveMode.Read);
                foreach (var entry in archive.Entries)
                {
                    if (string.IsNullOrEmpty(entry.Name)) continue;
                    var entryRel = entry.FullName.Replace('\\', '/').TrimStart('/');
                    if (entryRel.Contains("..", StringComparison.Ordinal)) continue;
                    var destPath = Path.GetFullPath(Path.Combine(gamecubeRoot, entryRel));
                    if (!destPath.StartsWith(gamecubeRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) continue;

                    Directory.CreateDirectory(Path.GetDirectoryName(destPath)!);
                    await using var entryStream = entry.Open();
                    await using var outFile = System.IO.File.Create(destPath);
                    await entryStream.CopyToAsync(outFile).ConfigureAwait(false);
                }

                Logger.LogInformation("[JellyEmu] Extracted gamecube-webgpu-assets.zip into {Root}", gamecubeRoot);
                return System.IO.File.Exists(localPath);
            }
            catch (Exception ex)
            {
                Logger.LogWarning(ex, "[JellyEmu] Failed to extract gamecube-webgpu-assets.zip");
                return false;
            }
            finally
            {
                _gamecubeExtractLock.Release();
            }
        }

        private IActionResult ServeBytes(byte[] bytes, string filename)
        {
            ApplyCrossOriginIsolationHeaders();
            Response.Headers["Cross-Origin-Resource-Policy"] = "cross-origin";
            Response.Headers["Access-Control-Allow-Origin"] = "*";
            Response.Headers["Cache-Control"] = "private, max-age=300";
            Response.Headers["CDN-Cache-Control"] = "no-store";

            var contentType = GetMimeType(filename);
            if (HttpMethods.IsHead(Request.Method))
            {
                Response.ContentLength = bytes.Length;
                Response.ContentType = contentType;
                return Ok();
            }

            return File(bytes, contentType);
        }

        private static string GetMimeType(string path)
        {
            var ext = Path.GetExtension(path).ToLowerInvariant();
            return ext switch
            {
                ".js" or ".mjs" => "application/javascript",
                ".wasm" => "application/wasm",
                ".data" or ".bin" => "application/octet-stream",
                ".json" => "application/json",
                ".css" => "text/css",
                ".glsl" or ".glslp" => "text/plain",
                _ => "application/octet-stream"
            };
        }
    }
}
