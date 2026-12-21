using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using JellyEmu.Controllers;
using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace JellyEmu.Services
{
    /// <summary>
    /// Hosted service that checks for updates to the JellyEmu Cosmetics Pack on server startup
    /// using an MD5 checksum file. Fails quietly with LogInformation when offline.
    /// </summary>
    public class JellyEmuCosmeticsSyncService : IHostedService
    {
        private const string CatalogCacheKey = "jellyemu:cosmetics:catalog";
        private const long MaxZipBytes = 10 * 1024 * 1024;
        private const int MaxSvgBytes = 64 * 1024;
        private static readonly Regex SafeSlugRegex = new("^[a-z0-9-]+$", RegexOptions.Compiled);

        private readonly IApplicationPaths _appPaths;
        private readonly IHttpClientFactory _httpClientFactory;
        private readonly JellyEmuCacheService _cacheService;
        private readonly ILogger<JellyEmuCosmeticsSyncService> _logger;

        public JellyEmuCosmeticsSyncService(
            IApplicationPaths appPaths,
            IHttpClientFactory httpClientFactory,
            JellyEmuCacheService cacheService,
            ILogger<JellyEmuCosmeticsSyncService> logger)
        {
            _appPaths = appPaths;
            _httpClientFactory = httpClientFactory;
            _cacheService = cacheService;
            _logger = logger;
        }

        public Task StartAsync(CancellationToken cancellationToken)
        {
            _ = Task.Run(() => SyncOnStartupAsync(CancellationToken.None));
            return Task.CompletedTask;
        }

        public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;

        private string GetCosmeticsRoot() => Path.Combine(_appPaths.DataPath, "jellyemu-cosmetics");
        private string GetPacksRoot() => Path.Combine(GetCosmeticsRoot(), "packs");
        private string GetLocalMd5Path() => Path.Combine(GetCosmeticsRoot(), "latest.md5");

        private async Task SyncOnStartupAsync(CancellationToken cancellationToken)
        {
            var packUrl = (Plugin.Instance?.Configuration.CosmeticsPackUrl ?? JellyEmuCosmeticsController.DefaultPackUrl).Trim();
            if (string.IsNullOrWhiteSpace(packUrl) ||
                !Uri.TryCreate(packUrl, UriKind.Absolute, out var zipUri) ||
                (zipUri.Scheme != Uri.UriSchemeHttps && zipUri.Scheme != Uri.UriSchemeHttp))
            {
                return;
            }

            try
            {
                var client = _httpClientFactory.CreateClient("JellyEmu");
                client.Timeout = TimeSpan.FromSeconds(15);

                string? remoteMd5 = null;
                var md5Url = packUrl.EndsWith(".md5", StringComparison.OrdinalIgnoreCase) ? packUrl : $"{packUrl}.md5";
                try
                {
                    using var md5Resp = await client.GetAsync(md5Url, cancellationToken).ConfigureAwait(false);
                    if (md5Resp.IsSuccessStatusCode)
                    {
                        var text = (await md5Resp.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false)).Trim();
                        var token = text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();
                        if (!string.IsNullOrWhiteSpace(token) && token.Length == 32)
                        {
                            remoteMd5 = token.ToLowerInvariant();
                        }
                    }
                }
                catch
                {
                    _logger.LogInformation("[JellyEmu Cosmetics] No network access to check cosmetics pack updates; using local packs.");
                    return;
                }

                var localMd5Path = GetLocalMd5Path();
                var localMd5 = File.Exists(localMd5Path)
                    ? (await File.ReadAllTextAsync(localMd5Path, cancellationToken).ConfigureAwait(false)).Trim().ToLowerInvariant()
                    : null;

                if (!string.IsNullOrEmpty(remoteMd5) && string.Equals(remoteMd5, localMd5, StringComparison.OrdinalIgnoreCase))
                {
                    _logger.LogInformation("[JellyEmu Cosmetics] Cosmetics pack is up to date (MD5 {Md5}).", remoteMd5);
                    return;
                }

                using var zipResp = await client.GetAsync(zipUri, HttpCompletionOption.ResponseHeadersRead, cancellationToken).ConfigureAwait(false);
                if (!zipResp.IsSuccessStatusCode)
                {
                    _logger.LogInformation("[JellyEmu Cosmetics] Unable to download cosmetics pack (HTTP {Status}); using local packs.", (int)zipResp.StatusCode);
                    return;
                }

                if (zipResp.Content.Headers.ContentLength.HasValue && zipResp.Content.Headers.ContentLength.Value > MaxZipBytes)
                {
                    _logger.LogInformation("[JellyEmu Cosmetics] Cosmetics pack exceeds max size; skipping sync.");
                    return;
                }

                await using var stream = await zipResp.Content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false);
                using var ms = new MemoryStream();
                var buffer = new byte[81920];
                int read;
                while ((read = await stream.ReadAsync(buffer, cancellationToken).ConfigureAwait(false)) > 0)
                {
                    ms.Write(buffer, 0, read);
                    if (ms.Length > MaxZipBytes)
                    {
                        _logger.LogInformation("[JellyEmu Cosmetics] Cosmetics pack exceeds max size; skipping sync.");
                        return;
                    }
                }

                var zipBytes = ms.ToArray();
                var computedMd5 = Convert.ToHexString(MD5.HashData(zipBytes)).ToLowerInvariant();
                if (!string.IsNullOrEmpty(localMd5) && string.Equals(computedMd5, localMd5, StringComparison.OrdinalIgnoreCase))
                {
                    _logger.LogInformation("[JellyEmu Cosmetics] Cosmetics pack is already up to date (MD5 {Md5}).", computedMd5);
                    return;
                }

                var (ok, packId, version, avatarCount, frameCount) = ExtractAndSanitizePack(zipBytes);
                if (!ok) return;

                Directory.CreateDirectory(GetCosmeticsRoot());
                await File.WriteAllTextAsync(localMd5Path, remoteMd5 ?? computedMd5, cancellationToken).ConfigureAwait(false);
                _cacheService.Evict(CatalogCacheKey);

                _logger.LogInformation(
                    "[JellyEmu Cosmetics] Synced pack '{PackId}' v{Version} (MD5 {Md5}): {Avatars} avatars, {Frames} frames.",
                    packId, version, remoteMd5 ?? computedMd5, avatarCount, frameCount);
            }
            catch
            {
                _logger.LogInformation("[JellyEmu Cosmetics] Unable to reach cosmetics pack over network; using local packs.");
            }
        }

        private (bool Ok, string PackId, string Version, int Avatars, int Frames) ExtractAndSanitizePack(byte[] zipBytes)
        {
            using var zipStream = new MemoryStream(zipBytes);
            using var archive = new ZipArchive(zipStream, ZipArchiveMode.Read);

            var manifestEntry = archive.Entries.FirstOrDefault(e =>
                e.FullName.Equals("pack.json", StringComparison.OrdinalIgnoreCase) ||
                e.FullName.EndsWith("/pack.json", StringComparison.OrdinalIgnoreCase));

            if (manifestEntry == null) return (false, string.Empty, string.Empty, 0, 0);

            var prefix = manifestEntry.FullName.Length > "pack.json".Length
                ? manifestEntry.FullName[..^"pack.json".Length]
                : string.Empty;

            string manifestJson;
            using (var ms = manifestEntry.Open())
            using (var sr = new StreamReader(ms))
            {
                manifestJson = sr.ReadToEnd();
            }

            using var doc = JsonDocument.Parse(manifestJson);
            var root = doc.RootElement;
            var packId = root.TryGetProperty("id", out var idProp) ? idProp.GetString() ?? string.Empty : string.Empty;
            var version = root.TryGetProperty("version", out var verProp) ? verProp.GetString() ?? "1.0.0" : "1.0.0";

            if (string.IsNullOrWhiteSpace(packId) || !SafeSlugRegex.IsMatch(packId))
            {
                return (false, string.Empty, string.Empty, 0, 0);
            }

            var packsRoot = Path.GetFullPath(GetPacksRoot());
            var targetDir = Path.GetFullPath(Path.Combine(packsRoot, packId));
            if (!targetDir.StartsWith(packsRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            {
                return (false, string.Empty, string.Empty, 0, 0);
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
                using var es = entry.Open();
                using var sr = new StreamReader(es);
                var cleanSvg = JellyEmuCosmeticsController.SanitizeSvgPublic(sr.ReadToEnd());
                File.WriteAllText(outPath, cleanSvg);

                if (rel.StartsWith("avatars/", StringComparison.OrdinalIgnoreCase)) savedAvatars++;
                else if (rel.StartsWith("frames/", StringComparison.OrdinalIgnoreCase)) savedFrames++;
            }

            File.WriteAllText(Path.Combine(targetDir, "pack.json"), manifestJson);
            return (true, packId, version, savedAvatars, savedFrames);
        }
    }
}
