using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.IO.Compression;
using JellyEmu.Services;
using Xunit;

namespace JellyEmu.Tests;

public sealed class CoreReleaseUpdaterTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "jellyemu-core-tests-" + Guid.NewGuid().ToString("N"));
    private static readonly byte[] Previous = [0, 97, 115, 109, 1];
    private static readonly byte[] NewBuild = [0, 97, 115, 109, 2];

    [Fact]
    public async Task SameChecksumDoesNotDownload()
    {
        var baseline = Seed("sample_libretro.wasm");
        var fake = new Release();
        fake.Add("sample_libretro.wasm.md5", Md5(Previous).ToUpperInvariant() + "  sample_libretro.wasm");
        var updater = Updater(fake);
        var result = await updater.CheckAsync("sample", baseline, default);
        Assert.False(result.Updated);
        Assert.Equal(Md5(Previous), result.LocalMd5);
        Assert.Equal(Md5(Previous), result.RemoteMd5);
        Assert.All(fake.Requests, name => Assert.EndsWith(".md5", name));
    }

    [Fact]
    public async Task NewChecksumInstallsWholeBundleAndReusesRevisionOnThrottledLaunch()
    {
        var baseline = Seed("sample_libretro.wasm");
        var fake = LibretroRelease();
        var updater = Updater(fake);
        var result = await updater.CheckAsync("sample", baseline, default);
        Assert.True(result.Updated);
        var revision = Assert.IsType<string>(result.Revision);
        Assert.True(CoreReleaseUpdater.IsChecksum(revision));
        Assert.Equal(Md5(NewBuild), result.RemoteMd5);
        Assert.Equal(NewBuild, File.ReadAllBytes(updater.ActiveWasm("sample")!));
        Assert.Equal("new glue", File.ReadAllText(Path.Combine(updater.RevisionRoot("sample", revision), "sample_libretro.js")));
        Assert.Equal(Previous, File.ReadAllBytes(baseline));
        Assert.Equal(1, fake.Requests.Count(x => x == "sample_libretro.js"));
        var second = await Updater(fake).CheckAsync("sample", baseline, default);
        Assert.True(second.Throttled);
        Assert.Equal(revision, second.Revision);
        Assert.Equal(1, fake.Requests.Count(x => x == "sample_libretro.wasm"));
    }

    [Fact]
    public async Task JsOnlyChangePublishesANewBundleEvenWithTheSameWasm()
    {
        var baseline = Seed("sample_libretro.wasm");
        var fake = LibretroRelease();
        var updater = Updater(fake);
        var initial = await updater.CheckAsync("sample", baseline, default);
        fake.Add("sample_libretro.js", "changed glue");
        fake.Add("sample_libretro.js.md5", Md5(Encoding.UTF8.GetBytes("changed glue")));
        var updated = await updater.CheckAsync("sample", baseline, default, TimeSpan.Zero);
        Assert.True(updated.Updated);
        Assert.Equal(updated.LocalMd5, updated.RemoteMd5);
        Assert.NotEqual(initial.Revision, updated.Revision);
        Assert.Equal(NewBuild, File.ReadAllBytes(updater.ActiveWasm("sample")!));
        Assert.Equal("changed glue", File.ReadAllText(Path.Combine(updater.RevisionRoot("sample", updated.Revision!), "sample_libretro.js")));
        Assert.Equal("new glue", File.ReadAllText(Path.Combine(updater.RevisionRoot("sample", initial.Revision!), "sample_libretro.js")));
    }

    [Fact]
    public async Task ACorruptDownloadedCoreIsRecoveredOnTheNextCheck()
    {
        var baseline = Seed("sample_libretro.wasm");
        var fake = LibretroRelease();
        var updater = Updater(fake);
        var initial = await updater.CheckAsync("sample", baseline, default);
        File.WriteAllBytes(updater.ActiveWasm("sample")!, Previous);
        var recovered = await updater.CheckAsync("sample", baseline, default, TimeSpan.Zero);
        Assert.True(recovered.Updated);
        Assert.NotEqual(initial.Revision, recovered.Revision);
        Assert.Equal(NewBuild, File.ReadAllBytes(updater.ActiveWasm("sample")!));
    }

    [Theory]
    [InlineData("wasm")]
    [InlineData("js")]
    [InlineData("moving-tag")]
    [InlineData("bad-sidecar")]
    public async Task BadReleaseNeverReplacesKnownGoodLocalAssets(string problem)
    {
        var baseline = Seed("sample_libretro.wasm");
        var fake = LibretroRelease();
        if (problem == "wasm") fake.Add("sample_libretro.wasm", Previous);
        if (problem == "js") fake.Assets.Remove("sample_libretro.js");
        if (problem == "bad-sidecar") fake.Add("sample_libretro.wasm.md5", new string('z', 32));
        if (problem == "moving-tag") fake.AddOnRepeat("sample_libretro.wasm.md5", Md5(Previous));
        var updater = Updater(fake);
        await Assert.ThrowsAnyAsync<Exception>(() => updater.CheckAsync("sample", baseline, default));
        Assert.Null(updater.ActiveRevision("sample"));
        Assert.Equal(Previous, File.ReadAllBytes(baseline));
        var store = Path.Combine(_root, "core-revisions", "sample");
        Assert.True(!Directory.Exists(store) || !Directory.EnumerateFileSystemEntries(store).Any());
    }

    [Fact]
    public async Task DolphinAliasUsesWebPathsButFetchesLooseGitHubAssetNamesAndUnpacksWorker()
    {
        var baseline = Seed(Path.Combine("gamecube", "web", "dolphin.wasm"));
        var fake = new Release();
        fake.Add("dolphin.wasm.md5", Md5(NewBuild));
        fake.Add("dolphin.wasm", NewBuild);
        fake.Add("dolphin.js", "new dolphin glue");
        using var zip = new MemoryStream();
        using (var archive = new ZipArchive(zip, ZipArchiveMode.Create, leaveOpen: true))
        using (var writer = new StreamWriter(archive.CreateEntry("web/host-worker.js").Open()))
        {
            writer.Write("worker");
        }
        fake.Add("gamecube-webgpu-assets.zip", zip.ToArray());

        var updater = Updater(fake);
        var result = await updater.CheckAsync("gamecube", baseline, default);
        Assert.Equal("dolphin", result.CoreId);
        Assert.True(result.Updated);
        Assert.Equal("worker", File.ReadAllText(Path.Combine(updater.RevisionRoot("dolphin", result.Revision!), "web", "host-worker.js")));
        Assert.Contains("dolphin.wasm", fake.Requests);
        Assert.DoesNotContain(fake.Requests, x => x.Contains('/'));
    }

    private CoreReleaseUpdater Updater(Release release) => new(_root, () => new HttpClient(release, disposeHandler: false));

    private string Seed(string path)
    {
        var full = Path.Join(_root, path);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        File.WriteAllBytes(full, Previous);
        return full;
    }

    private static string Md5(byte[] bytes) => Convert.ToHexStringLower(MD5.HashData(bytes));

    private static Release LibretroRelease()
    {
        var fake = new Release();
        fake.Add("sample_libretro.wasm.md5", Md5(NewBuild));
        fake.Add("sample_libretro.wasm", NewBuild);
        fake.Add("sample_libretro.js", "new glue");
        fake.Add("sample_libretro.js.md5", Md5(Encoding.UTF8.GetBytes("new glue")));
        return fake;
    }

    public void Dispose()
    {
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }

    private sealed class Release : HttpMessageHandler
    {
        internal Dictionary<string, byte[]> Assets { get; } = [];
        internal List<string> Requests { get; } = [];
        private readonly Dictionary<string, byte[]> _onRepeat = [];
        internal void Add(string name, byte[] bytes) => Assets[name] = bytes;
        internal void Add(string name, string text) => Add(name, Encoding.UTF8.GetBytes(text));
        internal void AddOnRepeat(string name, string text) => _onRepeat[name] = Encoding.UTF8.GetBytes(text);

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var name = request.RequestUri!.AbsolutePath[(request.RequestUri.AbsolutePath.LastIndexOf('/') + 1)..];
            var repeat = Requests.Contains(name);
            Requests.Add(name);
            if (repeat && _onRepeat.TryGetValue(name, out var next))
            {
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(next) });
            }
            if (!Assets.TryGetValue(name, out var bytes))
            {
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.NotFound));
            }
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(bytes) });
        }
    }
}
