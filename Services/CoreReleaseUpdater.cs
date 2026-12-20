using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace JellyEmu.Services;

internal sealed class CoreReleaseUpdater
{
    internal const string ReleaseBase = "https://github.com/Jellyfin-PG/RetroKit/releases/download/cores-latest/";
    private static readonly ConcurrentDictionary<string, SemaphoreSlim> Gates = new(StringComparer.OrdinalIgnoreCase);
    private static readonly ConcurrentDictionary<string, DateTimeOffset> LastCheck = new(StringComparer.OrdinalIgnoreCase);

    private readonly string _dataRoot;
    private readonly Func<HttpClient> _client;

    public CoreReleaseUpdater(string dataRoot, Func<HttpClient> client)
    {
        _dataRoot = dataRoot;
        _client = client;
    }

    internal record Result(string CoreId, bool Updated, string? LocalMd5, string? RemoteMd5, string? Revision, bool Throttled = false);
    internal record Asset(string ReleaseName, string RelativePath, bool Required = true, bool Extract = false);

    internal static bool IsCoreId(string? id) => id is not null && Regex.IsMatch(id, @"\A[a-zA-Z0-9_-]{1,64}\z");
    internal static bool IsChecksum(string? checksum) => checksum is not null && Regex.IsMatch(checksum, @"\A[0-9a-fA-F]{32}\z");
    internal static string Normalize(string id) => id.Equals("gamecube", StringComparison.OrdinalIgnoreCase) ? "dolphin" : id.ToLowerInvariant();

    internal static (string Category, Asset[] Assets) Describe(string core) => core switch
    {
        "play" => ("play", [
            new("Play.wasm", "Play.wasm"),
            new("Play.js", "Play.js"),
            new("Play.worker.js", "Play.worker.js", false)]),
        "dolphin" => ("gamecube", [
            new("dolphin.wasm", "web/dolphin.wasm"),
            new("dolphin.js", "web/dolphin.js"),
            new("dolphin.worker.js", "web/dolphin.worker.js", false),
            new("gamecube-webgpu-assets.zip", "gamecube-webgpu-assets.zip", Extract: true)]),
        "ppsspp" => ("cores", [
            new("ppsspp_libretro.wasm", "ppsspp_libretro.wasm"),
            new("ppsspp_libretro.js", "ppsspp_libretro.js"),
            new("ppsspp_libretro.worker.js", "ppsspp_libretro.worker.js", false),
            new("ppsspp_libretro.data", "ppsspp_libretro.data", false),
            new("ppsspp-assets.zip", "ppsspp-assets.zip")]),
        _ => ("cores", [
            new($"{core}_libretro.wasm", $"{core}_libretro.wasm"),
            new($"{core}_libretro.js", $"{core}_libretro.js"),
            new($"{core}_libretro.worker.js", $"{core}_libretro.worker.js", false),
            new($"{core}_libretro.data", $"{core}_libretro.data", false)]),
    };

    private string Store(string core) => Path.Combine(_dataRoot, "core-revisions", Normalize(core));
    internal string RevisionRoot(string core, string revision) => Path.Combine(Store(core), revision);

    internal string? ActiveRevision(string core)
    {
        var marker = Path.Combine(Store(core), "active");
        try
        {
            var revision = File.ReadAllText(marker).Trim();
            var bundle = Describe(Normalize(core)).Assets;
            return IsChecksum(revision)
                && File.Exists(Path.Combine(RevisionRoot(core, revision), bundle[0].RelativePath))
                && File.Exists(Path.Combine(RevisionRoot(core, revision), bundle[1].RelativePath))
                ? revision : null;
        }
        catch (IOException) { return null; }
    }

    internal string? ActiveWasm(string core)
    {
        var revision = ActiveRevision(core);
        return revision is null ? null : Path.Combine(RevisionRoot(core, revision), Describe(Normalize(core)).Assets[0].RelativePath);
    }

    internal async Task<Result> CheckAsync(string core, string baselinePath, CancellationToken cancellationToken, TimeSpan? pollInterval = null)
    {
        core = Normalize(core);
        var store = Store(core);
        var gate = Gates.GetOrAdd(store, _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            var active = ActiveRevision(core);
            var currentPath = ActiveWasm(core) ?? baselinePath;
            if (!File.Exists(currentPath))
            {
                return new(core, false, null, null, null);
            }
            if (LastCheck.TryGetValue(store, out var last) && DateTimeOffset.UtcNow - last < (pollInterval ?? TimeSpan.FromMinutes(5)))
            {
                return new(core, false, null, null, active, true);
            }

            using var client = _client();
            using var compareTimeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            compareTimeout.CancelAfter(TimeSpan.FromSeconds(4));
            var (_, bundle) = Describe(core);
            var local = await HashAsync(currentPath, cancellationToken).ConfigureAwait(false);
            var release = await ChecksumAsync(client, bundle[0].ReleaseName, compareTimeout.Token).ConfigureAwait(false);
            if (release is null)
            {
                LastCheck[store] = DateTimeOffset.UtcNow;
                return new(core, false, local, null, active);
            }

            var checksums = await BundleChecksumsAsync(client, bundle, release, compareTimeout.Token).ConfigureAwait(false);
            var currentRoot = active is not null
                ? RevisionRoot(core, active)
                : core == "dolphin" ? Path.GetDirectoryName(Path.GetDirectoryName(currentPath))! : Path.GetDirectoryName(currentPath)!;

            // A new JS shim, worker or asset archive can ship without a Wasm
            // change. Compare every available sidecar, not just the binary.
            var matches = string.Equals(local, release, StringComparison.OrdinalIgnoreCase);
            for (var i = 1; i < bundle.Length && matches; i++)
            {
                if (checksums[i] is not { } expected) continue;
                var current = Path.Combine(currentRoot, bundle[i].RelativePath);
                matches = File.Exists(current) && await HashAsync(current, cancellationToken).ConfigureAwait(false) == expected;
            }
            if (matches)
            {
                LastCheck[store] = DateTimeOffset.UtcNow;
                return new(core, false, local, release, active);
            }

            var revision = BundleRevision(bundle, checksums);
            using var installTimeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            installTimeout.CancelAfter(TimeSpan.FromSeconds(25));
            revision = await InstallAsync(client, core, bundle, checksums, revision, installTimeout.Token).ConfigureAwait(false);
            LastCheck[store] = DateTimeOffset.UtcNow;
            return new(core, true, local, release, revision);
        }
        finally { gate.Release(); }
    }

    private static async Task<string?[]> BundleChecksumsAsync(HttpClient client, Asset[] bundle, string? wasm, CancellationToken cancellationToken)
    {
        var checks = new Task<string?>[bundle.Length];
        checks[0] = Task.FromResult(wasm);
        for (var i = 1; i < bundle.Length; i++)
        {
            checks[i] = ChecksumAsync(client, bundle[i].ReleaseName, cancellationToken);
        }
        return await Task.WhenAll(checks).ConfigureAwait(false);
    }

    private static string BundleRevision(Asset[] bundle, string?[] checksums)
    {
        var input = new StringBuilder();
        for (var i = 0; i < bundle.Length; i++)
        {
            input.Append(bundle[i].ReleaseName).Append('=').Append(checksums[i]).Append('\n');
        }
        return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(input.ToString())))[..32];
    }

    private async Task<string> InstallAsync(HttpClient client, string core, Asset[] bundle, string?[] checksums, string revision, CancellationToken cancellationToken)
    {
        var store = Store(core);
        Directory.CreateDirectory(store);
        var fingerprint = revision;
        var target = RevisionRoot(core, revision);
        if (Directory.Exists(target) && !await IsUsableAsync(core, target, bundle, checksums, cancellationToken).ConfigureAwait(false))
        {
            // A damaged directory may already have URLs in a browser cache.
            // Install a repaired copy under a fresh URL, then switch the marker.
            revision = Guid.NewGuid().ToString("N");
            target = RevisionRoot(core, revision);
        }
        var stage = Path.Combine(store, $".download-{Guid.NewGuid():N}");
        var marker = Path.Combine(store, $".active-{Guid.NewGuid():N}");
        try
        {
            // Only complete, verified directories ever enter the revision namespace.
            if (!Directory.Exists(target))
            {
                Directory.CreateDirectory(stage);
                for (var i = 0; i < bundle.Length; i++)
                {
                    var asset = bundle[i];
                    var destination = Path.Combine(stage, asset.RelativePath);
                    Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
                    using var response = await RequestAsync(client, asset.ReleaseName, cancellationToken).ConfigureAwait(false);
                    if (!asset.Required && checksums[i] is null && response.StatusCode == HttpStatusCode.NotFound)
                    {
                        continue;
                    }
                    response.EnsureSuccessStatusCode();
                    await using (var file = File.Create(destination))
                    {
                        await response.Content.CopyToAsync(file, cancellationToken).ConfigureAwait(false);
                        if (file.Length == 0) throw new InvalidDataException($"Empty release asset: {asset.ReleaseName}");
                    }
                    var expected = checksums[i];
                    if (expected is not null && !string.Equals(expected, await HashAsync(destination, cancellationToken).ConfigureAwait(false), StringComparison.OrdinalIgnoreCase))
                    {
                        throw new InvalidDataException($"Checksum changed for release asset {asset.ReleaseName}.");
                    }
                    if (asset.Extract)
                    {
                        // ZipFile prevents traversal; do not allow an archive to overwrite
                        // verified loose binaries or to publish partial contents.
                        ZipFile.ExtractToDirectory(destination, stage, overwriteFiles: false);
                    }
                }
                if (core == "dolphin" && !File.Exists(Path.Combine(stage, "web", "host-worker.js")))
                {
                    throw new InvalidDataException("The GameCube release archive lacks its host worker.");
                }

                // The release tag is mutable. Do not activate an already superseded stage.
                var latestWasm = await ChecksumAsync(client, bundle[0].ReleaseName, cancellationToken).ConfigureAwait(false);
                var latest = await BundleChecksumsAsync(client, bundle, latestWasm, cancellationToken).ConfigureAwait(false);
                if (BundleRevision(bundle, latest) != fingerprint)
                {
                    throw new InvalidDataException("GitHub changed the release during download.");
                }
                Directory.Move(stage, target);
            }
            await File.WriteAllTextAsync(marker, revision, cancellationToken).ConfigureAwait(false);
            File.Move(marker, Path.Combine(store, "active"), overwrite: true);
            return revision;
        }
        finally
        {
            if (Directory.Exists(stage)) Directory.Delete(stage, recursive: true);
            if (File.Exists(marker)) File.Delete(marker);
        }
    }

    private static async Task<bool> IsUsableAsync(string core, string target, Asset[] bundle, string?[] checksums, CancellationToken cancellationToken)
    {
        if (core == "dolphin" && !File.Exists(Path.Combine(target, "web", "host-worker.js")))
        {
            return false;
        }
        for (var i = 0; i < bundle.Length; i++)
        {
            var path = Path.Combine(target, bundle[i].RelativePath);
            if ((bundle[i].Required || checksums[i] is not null) && !File.Exists(path))
            {
                return false;
            }
            if (checksums[i] is { } expected && await HashAsync(path, cancellationToken).ConfigureAwait(false) != expected)
            {
                return false;
            }
        }
        return true;
    }

    private static async Task<string?> ChecksumAsync(HttpClient client, string asset, CancellationToken cancellationToken)
    {
        using var response = await RequestAsync(client, $"{asset}.md5", cancellationToken).ConfigureAwait(false);
        if (response.StatusCode == HttpStatusCode.NotFound) return null;
        response.EnsureSuccessStatusCode();
        var raw = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
        var token = raw.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries) is [var first, ..] ? first : null;
        if (!IsChecksum(token)) throw new InvalidDataException($"Malformed MD5 sidecar for {asset}.");
        return token!.ToLowerInvariant();
    }

    private static async Task<HttpResponseMessage> RequestAsync(HttpClient client, string asset, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, ReleaseBase + Uri.EscapeDataString(asset));
        request.Headers.CacheControl = new CacheControlHeaderValue { NoCache = true };
        return await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellationToken).ConfigureAwait(false);
    }

    internal static async Task<string> HashAsync(string path, CancellationToken cancellationToken)
    {
        await using var file = File.OpenRead(path);
        return Convert.ToHexStringLower(await MD5.HashDataAsync(file, cancellationToken).ConfigureAwait(false));
    }
}
