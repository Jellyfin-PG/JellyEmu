using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Net.Mime;
using System.Text.Json;
using System.Text.RegularExpressions;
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
    /// Manages offline-first JellyEmu Cosmetics Packs (Avatars &amp; Frames).
    /// Downloads and sanitizes release zip packs locally so clients never hit external hosts.
    /// </summary>
    [ApiController]
    public class JellyEmuCosmeticsController : JellyEmuBaseController
    {
        public const string DefaultPackUrl =
            "https://github.com/Jellyfin-PG/JellyEmu-Cosmetics/releases/latest/download/jellyemu-core-pack.zip";
        private const string CatalogCacheKey = "jellyemu:cosmetics:catalog";
        private const long MaxZipBytes = 10 * 1024 * 1024;
        private const int MaxSvgBytes = 64 * 1024;

        private static readonly Regex SafeSlugRegex = new("^[a-z0-9-]+$", RegexOptions.Compiled);
        private static readonly Regex ForbiddenTagRegex = new(
            @"<(script|foreignObject)\b[^>]*>[\s\S]*?</\1\s*>|<(script|foreignObject)\b[^>]*/>",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex InlineEventRegex = new(
            @"\s+on[a-z]+\s*=\s*(?:""[^""]*""|'[^']*'|[^\s>]+)",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex UnsafeCssRegex = new(
            @"@import\b[^;]*;|url\(\s*['""]?\s*(?:https?:|javascript:)[^)]*\)",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        public JellyEmuCosmeticsController(
            ILibraryManager libraryManager,
            IApplicationPaths appPaths,
            ILogger<JellyEmuCosmeticsController> logger,
            JellyEmuEjsManager ejsManager,
            JellyEmuSessionService sessionService,
            IHttpClientFactory httpClientFactory)
            : base(libraryManager, appPaths, logger, ejsManager, sessionService, httpClientFactory) { }

        private string GetPacksRootDir()
            => Path.Combine(AppPaths.DataPath, "jellyemu-cosmetics", "packs");

        public static string SanitizeSvgPublic(string svg) => SanitizeSvg(svg);

        private static string SanitizeSvg(string svg)
        {
            var clean = ForbiddenTagRegex.Replace(svg, string.Empty);
            clean = InlineEventRegex.Replace(clean, string.Empty);
            clean = UnsafeCssRegex.Replace(clean, string.Empty);
            return clean.Trim();
        }

        private sealed class PackManifest
        {
            public string id { get; set; } = string.Empty;
            public string name { get; set; } = string.Empty;
            public string version { get; set; } = "1.0.0";
            public string author { get; set; } = string.Empty;
            public List<PackAvatarEntry> avatars { get; set; } = new();
            public List<PackFrameEntry> frames { get; set; } = new();
        }

        private sealed class PackAvatarEntry
        {
            public string id { get; set; } = string.Empty;
            public string label { get; set; } = string.Empty;
            public bool animated { get; set; }
            public string bg { get; set; } = "#18181b";
            public string file { get; set; } = string.Empty;
        }

        private sealed class PackFrameEntry
        {
            public string id { get; set; } = string.Empty;
            public string label { get; set; } = string.Empty;
            public bool animated { get; set; }
            public string file { get; set; } = string.Empty;
        }

        public class SyncPackRequest
        {
            public string? url { get; set; }
        }

        /// <summary>
        /// Returns all locally installed cosmetics pack avatars and frames.
        /// Pass ?refresh=true to bypass cache and rescan extracted pack directories.
        /// Path: GET /jellyemu/avatars/catalog
        /// </summary>
        [AllowAnonymous]
        [HttpGet("/jellyemu/avatars/catalog")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        public IActionResult GetCosmeticsCatalog([FromQuery] bool refresh = false)
        {
            if (refresh)
            {
                CacheService.Evict(CatalogCacheKey);
            }
            else if (CacheService.TryGetValue<object>(CatalogCacheKey, out var cached) && cached != null)
            {
                return Ok(cached);
            }

            var avatars = new List<object>();
            var frames = new List<object>();
            var packs = new List<object>();

            var root = GetPacksRootDir();
            if (Directory.Exists(root))
            {
                var jsonOpts = new JsonSerializerOptions { PropertyNameCaseInsensitive = true };
                foreach (var dir in Directory.GetDirectories(root))
                {
                    var manifestPath = Path.Combine(dir, "pack.json");
                    if (!System.IO.File.Exists(manifestPath)) continue;

                    try
                    {
                        var manifest = JsonSerializer.Deserialize<PackManifest>(System.IO.File.ReadAllText(manifestPath), jsonOpts);
                        if (manifest == null || string.IsNullOrWhiteSpace(manifest.id)) continue;

                        int avatarCount = 0;
                        foreach (var a in manifest.avatars)
                        {
                            var full = Path.GetFullPath(Path.Combine(dir, a.file.Replace('/', Path.DirectorySeparatorChar)));
                            if (!full.StartsWith(Path.GetFullPath(dir) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) continue;
                            if (!System.IO.File.Exists(full)) continue;
                            var svg = SanitizeSvg(System.IO.File.ReadAllText(full));
                            if (string.IsNullOrWhiteSpace(svg)) continue;
                            avatars.Add(new { id = a.id, label = a.label, animated = a.animated, bg = a.bg, svg, packId = manifest.id });
                            avatarCount++;
                        }

                        int frameCount = 0;
                        foreach (var f in manifest.frames)
                        {
                            var full = Path.GetFullPath(Path.Combine(dir, f.file.Replace('/', Path.DirectorySeparatorChar)));
                            if (!full.StartsWith(Path.GetFullPath(dir) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) continue;
                            if (!System.IO.File.Exists(full)) continue;
                            var svg = SanitizeSvg(System.IO.File.ReadAllText(full));
                            if (string.IsNullOrWhiteSpace(svg)) continue;
                            frames.Add(new { id = f.id, label = f.label, animated = f.animated, previewStyle = string.Empty, svg, packId = manifest.id });
                            frameCount++;
                        }

                        packs.Add(new
                        {
                            id = manifest.id,
                            name = string.IsNullOrWhiteSpace(manifest.name) ? manifest.id : manifest.name,
                            version = manifest.version,
                            author = manifest.author,
                            avatarCount,
                            frameCount
                        });
                    }
                    catch (Exception ex)
                    {
                        Logger.LogWarning(ex, "[JellyEmu] Failed to read cosmetics pack manifest at {Path}", manifestPath);
                    }
                }
            }

            var result = new { packs, avatars, frames };
            CacheService.Set(CatalogCacheKey, (object)result, slidingExpiration: TimeSpan.FromMinutes(30));
            return Ok(result);
        }

        /// <summary>
        /// Downloads, validates, sanitizes, and installs a cosmetics pack zip from a URL.
        /// Path: POST /jellyemu/avatars/packs/sync
        /// </summary>
        [Authorize]
        [HttpPost("/jellyemu/avatars/packs/sync")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public async Task<IActionResult> SyncCosmeticsPack([FromBody] SyncPackRequest? request, CancellationToken cancellationToken)
        {
            var rawUrl = !string.IsNullOrWhiteSpace(request?.url)
                ? request!.url!.Trim()
                : (Plugin.Instance?.Configuration.CosmeticsPackUrl ?? DefaultPackUrl).Trim();

            if (!Uri.TryCreate(rawUrl, UriKind.Absolute, out var uri) ||
                (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp))
            {
                return BadRequest(new { success = false, message = "Please provide a valid http or https zip URL." });
            }

            byte[] zipBytes;
            try
            {
                var client = HttpClientFactory.CreateClient("JellyEmu");
                client.Timeout = TimeSpan.FromSeconds(30);
                using var resp = await client.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, cancellationToken).ConfigureAwait(false);
                if (!resp.IsSuccessStatusCode)
                {
                    return BadRequest(new { success = false, message = $"Download failed with status {(int)resp.StatusCode}." });
                }
                if (resp.Content.Headers.ContentLength.HasValue && resp.Content.Headers.ContentLength.Value > MaxZipBytes)
                {
                    return BadRequest(new { success = false, message = "Cosmetics pack exceeds maximum allowed size (10 MB)." });
                }

                await using var stream = await resp.Content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false);
                using var ms = new MemoryStream();
                var buffer = new byte[81920];
                int read;
                while ((read = await stream.ReadAsync(buffer, cancellationToken).ConfigureAwait(false)) > 0)
                {
                    ms.Write(buffer, 0, read);
                    if (ms.Length > MaxZipBytes)
                    {
                        return BadRequest(new { success = false, message = "Cosmetics pack exceeds maximum allowed size (10 MB)." });
                    }
                }
                zipBytes = ms.ToArray();
            }
            catch (Exception ex)
            {
                Logger.LogWarning(ex, "[JellyEmu] Failed to download cosmetics pack from {Url}", SanitizeForLog(rawUrl));
                return BadRequest(new { success = false, message = "Failed to download cosmetics pack zip." });
            }

            try
            {
                using var zipStream = new MemoryStream(zipBytes);
                using var archive = new ZipArchive(zipStream, ZipArchiveMode.Read);

                var manifestEntry = archive.Entries.FirstOrDefault(e =>
                    e.FullName.Equals("pack.json", StringComparison.OrdinalIgnoreCase) ||
                    e.FullName.EndsWith("/pack.json", StringComparison.OrdinalIgnoreCase));

                if (manifestEntry == null)
                {
                    return BadRequest(new { success = false, message = "Zip archive does not contain a pack.json manifest." });
                }

                var prefix = manifestEntry.FullName.Length > "pack.json".Length
                    ? manifestEntry.FullName[..^"pack.json".Length]
                    : string.Empty;

                PackManifest? manifest;
                await using (var mStream = manifestEntry.Open())
                {
                    manifest = await JsonSerializer.DeserializeAsync<PackManifest>(
                        mStream,
                        new JsonSerializerOptions { PropertyNameCaseInsensitive = true },
                        cancellationToken).ConfigureAwait(false);
                }

                if (manifest == null || string.IsNullOrWhiteSpace(manifest.id) || !SafeSlugRegex.IsMatch(manifest.id))
                {
                    return BadRequest(new { success = false, message = "pack.json is missing a valid slug id (a-z, 0-9, -)." });
                }

                var targetDir = Path.GetFullPath(Path.Combine(GetPacksRootDir(), manifest.id));
                var rootFull = Path.GetFullPath(GetPacksRootDir());
                if (!targetDir.StartsWith(rootFull + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                {
                    return BadRequest(new { success = false, message = "Invalid pack id path." });
                }

                if (Directory.Exists(targetDir)) Directory.Delete(targetDir, true);
                Directory.CreateDirectory(targetDir);

                int savedAvatars = 0;
                int savedFrames = 0;

                foreach (var entry in archive.Entries)
                {
                    if (string.IsNullOrEmpty(entry.Name)) continue;
                    var rel = entry.FullName.Replace('\\', '/');
                    if (!string.IsNullOrEmpty(prefix))
                    {
                        if (!rel.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) continue;
                        rel = rel[prefix.Length..];
                    }
                    if (rel.Contains("..", StringComparison.Ordinal) || rel.StartsWith('/')) continue;
                    if (!rel.EndsWith(".svg", StringComparison.OrdinalIgnoreCase)) continue;
                    if (entry.Length > MaxSvgBytes) continue;

                    var outPath = Path.GetFullPath(Path.Combine(targetDir, rel.Replace('/', Path.DirectorySeparatorChar)));
                    if (!outPath.StartsWith(targetDir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) continue;

                    Directory.CreateDirectory(Path.GetDirectoryName(outPath)!);
                    string rawSvg;
                    await using (var es = entry.Open())
                    using (var sr = new StreamReader(es))
                    {
                        rawSvg = await sr.ReadToEndAsync(cancellationToken).ConfigureAwait(false);
                    }
                    var cleanSvg = SanitizeSvg(rawSvg);
                    await System.IO.File.WriteAllTextAsync(outPath, cleanSvg, cancellationToken).ConfigureAwait(false);

                    if (rel.StartsWith("avatars/", StringComparison.OrdinalIgnoreCase)) savedAvatars++;
                    else if (rel.StartsWith("frames/", StringComparison.OrdinalIgnoreCase)) savedFrames++;
                }

                await System.IO.File.WriteAllTextAsync(
                    Path.Combine(targetDir, "pack.json"),
                    JsonSerializer.Serialize(manifest, new JsonSerializerOptions { WriteIndented = true }),
                    cancellationToken).ConfigureAwait(false);

                CacheService.Evict(CatalogCacheKey);
                Logger.LogInformation("[JellyEmu] Synced cosmetics pack '{PackId}' v{Version} ({Avatars} avatars, {Frames} frames)",
                    manifest.id, manifest.version, savedAvatars, savedFrames);

                return Ok(new
                {
                    success = true,
                    packId = manifest.id,
                    name = string.IsNullOrWhiteSpace(manifest.name) ? manifest.id : manifest.name,
                    version = manifest.version,
                    avatars = savedAvatars,
                    frames = savedFrames
                });
            }
            catch (Exception ex)
            {
                Logger.LogWarning(ex, "[JellyEmu] Failed to extract cosmetics pack zip");
                return BadRequest(new { success = false, message = "Failed to extract or validate cosmetics pack zip." });
            }
        }
    }
}
