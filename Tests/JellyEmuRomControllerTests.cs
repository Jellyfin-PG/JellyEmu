using System;
using System.IO;
using System.IO.Compression;
using System.Net.Http;
using System.Security.Claims;
using System.Threading.Tasks;
using JellyEmu.Controllers;
using JellyEmu.Services;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;
using JellyfinUser = Jellyfin.Database.Implementations.Entities.User;

namespace JellyEmu.Tests
{
    public class JellyEmuRomControllerTests
    {
        [Fact]
        public async Task Rom_CacheVersion_ChangesWhenFileChanges()
        {
            var (controller, libraryManagerMock, tempDir) = CreateController();
            try
            {
                var path = Path.Combine(tempDir, "game.chd");
                await File.WriteAllTextAsync(path, "first");
                var itemId = Guid.NewGuid();
                var item = RomItem(path);
                libraryManagerMock.Setup(l => l.GetItemById(itemId)).Returns(item.Object);
                controller.Request.Method = "HEAD";

                Assert.IsType<OkResult>(await controller.Rom(itemId.ToString("N"), cacheVersion: true));
                var first = controller.Response.Headers["X-Rom-Version"].ToString();
                Assert.NotEmpty(first);
                Assert.Equal("5", controller.Response.Headers["X-Rom-Size"].ToString());
                Assert.False(controller.Response.Headers.ContainsKey("X-Rom-Hash"));

                await File.WriteAllTextAsync(path, "changed file");
                Assert.IsType<OkResult>(await controller.Rom(itemId.ToString("N"), cacheVersion: true));
                Assert.NotEqual(first, controller.Response.Headers["X-Rom-Version"].ToString());
            }
            finally
            {
                Directory.Delete(tempDir, true);
            }
        }

        private static (JellyEmuRomController controller, Mock<ILibraryManager> libraryManagerMock, string tempDir) CreateController()
        {
            var tempDir = Path.Combine(Path.GetTempPath(), "je_test_" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(tempDir);

            var libraryManagerMock = new Mock<ILibraryManager>();
            var appPathsMock = new Mock<IApplicationPaths>();
            appPathsMock.Setup(a => a.PluginConfigurationsPath).Returns(tempDir);
            appPathsMock.Setup(a => a.DataPath).Returns(tempDir);

            var httpClientFactoryMock = new Mock<IHttpClientFactory>();
            var platformResolver = new PlatformResolver(NullLogger<PlatformResolver>.Instance);
            var fileService = new JellyEmuFileService(libraryManagerMock.Object, appPathsMock.Object, NullLogger<JellyEmuFileService>.Instance);

            var userManagerMock = new Mock<IUserManager>();
            userManagerMock.Setup(u => u.GetUserById(TestUser.Id)).Returns(TestUser);

            var controller = new JellyEmuRomController(
                libraryManagerMock.Object,
                appPathsMock.Object,
                NullLogger<JellyEmuRomController>.Instance,
                null!,
                null!,
                httpClientFactoryMock.Object,
                platformResolver,
                fileService,
                userManagerMock.Object);

            controller.ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(
                        new[] { new Claim("Jellyfin-UserId", TestUser.Id.ToString()) }, "Test"))
                }
            };

            return (controller, libraryManagerMock, tempDir);
        }

        private static readonly JellyfinUser TestUser = new JellyfinUser("player", "default", "default");

        /// <summary>A JellyEmu-tagged Book visible to <see cref="TestUser"/> unless <paramref name="visible"/> is false.</summary>
        private static Mock<Book> RomItem(string path, bool visible = true, string[]? tags = null)
        {
            var mock = new Mock<Book>();
            mock.Setup(i => i.Path).Returns(path);
            mock.Setup(i => i.IsVisible(It.IsAny<JellyfinUser>(), It.IsAny<bool>())).Returns(visible);
            mock.Object.Tags = tags ?? new[] { "JellyEmu", "Game" };
            return mock;
        }

        [Fact]
        public async Task Rom_ServesSingleFileDirectly_WhenDirectoryContainsSingleArchive()
        {
            var (controller, libraryManagerMock, tempDir) = CreateController();
            try
            {
                // Create game folder DOS/Doom/Doom.zip
                var gameDir = Path.Combine(tempDir, "Doom");
                Directory.CreateDirectory(gameDir);
                var zipPath = Path.Combine(gameDir, "Doom.zip");
                await File.WriteAllBytesAsync(zipPath, new byte[] { 0x50, 0x4B, 0x05, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 });

                var itemId = Guid.NewGuid();
                var mockItem = RomItem(gameDir);
                libraryManagerMock.Setup(l => l.GetItemById(itemId)).Returns(mockItem.Object);

                var result = await controller.Rom(itemId.ToString("N"));

                var fileResult = Assert.IsType<FileStreamResult>(result);
                Assert.Equal("application/octet-stream", fileResult.ContentType);
                Assert.True(fileResult.EnableRangeProcessing);
                Assert.Contains("Doom.zip", controller.Response.Headers["Content-Disposition"].ToString());
                fileResult.FileStream.Dispose();
            }
            finally
            {
                if (Directory.Exists(tempDir))
                {
                    Directory.Delete(tempDir, true);
                }
            }
        }

        [Fact]
        public async Task Rom_CreatesValidTemporaryZip_WhenDirectoryContainsMultipleFiles()
        {
            var (controller, libraryManagerMock, tempDir) = CreateController();
            try
            {
                // Create multi-file folder DOS/Wolf3D with exe and data files
                var gameDir = Path.Combine(tempDir, "Wolf3D");
                Directory.CreateDirectory(gameDir);
                var exePath = Path.Combine(gameDir, "WOLF3D.EXE");
                var datPath = Path.Combine(gameDir, "GAMEMAPS.WL6");
                await File.WriteAllTextAsync(exePath, "MOCK_EXE");
                await File.WriteAllTextAsync(datPath, "MOCK_DATA");

                var itemId = Guid.NewGuid();
                var mockItem = RomItem(gameDir);
                libraryManagerMock.Setup(l => l.GetItemById(itemId)).Returns(mockItem.Object);

                var result = await controller.Rom(itemId.ToString("N"));

                var fileResult = Assert.IsType<FileStreamResult>(result);
                Assert.Equal("application/zip", fileResult.ContentType);
                Assert.True(fileResult.EnableRangeProcessing);
                Assert.Contains("Wolf3D.zip", controller.Response.Headers["Content-Disposition"].ToString());

                // Verify that the generated stream is a valid readable zip archive
                using (var archive = new ZipArchive(fileResult.FileStream, ZipArchiveMode.Read, leaveOpen: false))
                {
                    Assert.NotNull(archive.GetEntry("WOLF3D.EXE"));
                    Assert.NotNull(archive.GetEntry("GAMEMAPS.WL6"));
                }
            }
            finally
            {
                if (Directory.Exists(tempDir))
                {
                    Directory.Delete(tempDir, true);
                }
            }
        }

        [Fact]
        public async Task Rom_SetsNoCryptoFlag_WhenServingDecrypted3dsRomWithStaleHeader()
        {
            var (controller, libraryManagerMock, tempDir) = CreateController();
            try
            {
                var image = N3dsRomInspectorTests.BuildNcsd(bootPlain: true, bootNoCryptoFlag: false);
                var romPath = Path.Join(tempDir, "Game (Europe) Decrypted.3ds");
                await File.WriteAllBytesAsync(romPath, image);

                var itemId = Guid.NewGuid();
                var mockItem = RomItem(romPath);
                libraryManagerMock.Setup(l => l.GetItemById(itemId)).Returns(mockItem.Object);

                var result = await controller.Rom(itemId.ToString("N"));

                var fileResult = Assert.IsType<FileStreamResult>(result);
                Assert.True(fileResult.EnableRangeProcessing);
                using var served = new MemoryStream();
                await fileResult.FileStream.CopyToAsync(served);
                fileResult.FileStream.Dispose();

                var bytes = served.ToArray();
                Assert.Equal(image.Length, bytes.Length);
                Assert.Equal(0x04, bytes[0x4000 + 0x18F]);
                bytes[0x4000 + 0x18F] = image[0x4000 + 0x18F];
                Assert.Equal(image, bytes);

                // The library file itself is left untouched.
                Assert.Equal(image, await File.ReadAllBytesAsync(romPath));
            }
            finally
            {
                if (Directory.Exists(tempDir))
                {
                    Directory.Delete(tempDir, true);
                }
            }
        }

        [Fact]
        public async Task DownloadZip_ReturnsNotFound_WhenItemMissingOrEmpty()
        {
            var (controller, libraryManagerMock, tempDir) = CreateController();
            try
            {
                var missingId = Guid.NewGuid();
                libraryManagerMock.Setup(l => l.GetItemById(missingId)).Returns((BaseItem?)null);

                var result = await controller.DownloadZip(missingId.ToString("N"));

                Assert.IsType<NotFoundResult>(result);
            }
            finally
            {
                if (Directory.Exists(tempDir))
                {
                    Directory.Delete(tempDir, true);
                }
            }
        }

        [Theory]
        [InlineData("hidden")]   // user lacks library access / parental block
        [InlineData("nonrom")]   // untagged non-ROM item (e.g. an ebook)
        [InlineData("anonymous")]
        public async Task Rom_And_DownloadZip_ReturnNotFound_WhenNotAccessible(string scenario)
        {
            var (controller, libraryManagerMock, tempDir) = CreateController();
            try
            {
                string itemPath;
                if (scenario == "nonrom")
                {
                    var bookDir = Path.Combine(tempDir, "Book");
                    Directory.CreateDirectory(bookDir);
                    await File.WriteAllTextAsync(Path.Combine(bookDir, "novel.epub"), "EPUB");
                    itemPath = bookDir;
                }
                else
                {
                    var gameDir = Path.Combine(tempDir, "Secret");
                    Directory.CreateDirectory(gameDir);
                    await File.WriteAllTextAsync(Path.Combine(gameDir, "a.bin"), "A");
                    await File.WriteAllTextAsync(Path.Combine(gameDir, "b.bin"), "B");
                    itemPath = gameDir;
                }

                var itemId = Guid.NewGuid();
                var mockItem = RomItem(itemPath,
                    visible: scenario != "hidden",
                    tags: scenario == "nonrom" ? new[] { "Book" } : null);
                libraryManagerMock.Setup(l => l.GetItemById(itemId)).Returns(mockItem.Object);
                if (scenario == "anonymous")
                {
                    controller.ControllerContext.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity());
                }

                Assert.IsType<NotFoundResult>(await controller.Rom(itemId.ToString("N")));
                Assert.IsType<NotFoundResult>(await controller.DownloadZip(itemId.ToString("N")));
            }
            finally
            {
                if (Directory.Exists(tempDir))
                {
                    Directory.Delete(tempDir, true);
                }
            }
        }

        [Fact]
        public async Task Rom_ServesUntaggedValidRomFile()
        {
            var (controller, libraryManagerMock, tempDir) = CreateController();
            try
            {
                var romPath = Path.Combine(tempDir, "Pokemon - Yellow Version (UE, USA, SPAIN) [C][!].gbc");
                await File.WriteAllBytesAsync(romPath, new byte[] { 0x00, 0xC3, 0x50, 0x01 });

                var itemId = Guid.NewGuid();
                var mockItem = RomItem(romPath, tags: Array.Empty<string>());
                libraryManagerMock.Setup(l => l.GetItemById(itemId)).Returns(mockItem.Object);

                var result = await controller.Rom(
                    itemId.ToString("N"),
                    filename: "Pokemon - Yellow Version (UE, USA, SPAIN) [C][!].gbc",
                    userId: TestUser.Id.ToString("N"));

                var fileResult = Assert.IsType<FileStreamResult>(result);
                fileResult.FileStream.Dispose();
            }
            finally
            {
                if (Directory.Exists(tempDir))
                {
                    Directory.Delete(tempDir, true);
                }
            }
        }

        [Theory]
        [InlineData("Pokemon - Yellow Version (UE, USA, SPAIN) [C][!].gbc", null, null)]
        [InlineData("Pokemon - Yellow Version (UE, USA, SPAIN) [C][!].gbc", "Pokemon - Yellow Version (UE, USA, SPAIN) [C][!].gbc", "8166b20067d24d628beed2989d28b063")]
        [InlineData("Super Mario 64 (USA).z64", null, "8166b20067d24d628beed2989d28b063")]
        [InlineData("Celeste.p8", "03c098d9da3ceaf1fdc67fa509ed8e91.p8", null)]
        [InlineData("Celeste.p8.png", "03c098d9da3ceaf1fdc67fa509ed8e91.p8.png", null)]
        public async Task Rom_ServesAllUrlConstructions(string diskFilename, string? routeFilename, string? queryUserId)
        {
            var (controller, libraryManagerMock, tempDir) = CreateController();
            try
            {
                var romPath = Path.Combine(tempDir, diskFilename);
                await File.WriteAllBytesAsync(romPath, new byte[] { 0x01, 0x02, 0x03, 0x04 });

                var itemId = Guid.NewGuid();
                var mockItem = RomItem(romPath, tags: Array.Empty<string>());
                libraryManagerMock.Setup(l => l.GetItemById(itemId)).Returns(mockItem.Object);

                var result = await controller.Rom(itemId.ToString("N"), routeFilename, queryUserId);

                var fileResult = Assert.IsType<FileStreamResult>(result);
                Assert.True(fileResult.EnableRangeProcessing);
                Assert.Contains(diskFilename, controller.Response.Headers["Content-Disposition"].ToString());
                fileResult.FileStream.Dispose();
            }
            finally
            {
                if (Directory.Exists(tempDir))
                {
                    Directory.Delete(tempDir, true);
                }
            }
        }

        [Fact]
        public async Task ListRomFiles_And_GetRomCompanionFile_ConstructAndServeEncodedFileUrlsWithPathBase()
        {
            var (controller, libraryManagerMock, tempDir) = CreateController();
            try
            {
                controller.ControllerContext.HttpContext.Request.PathBase = new PathString("/jellyfin");

                var gameDir = Path.Combine(tempDir, "Game");
                var discDir = Path.Combine(gameDir, "Disc 1");
                Directory.CreateDirectory(discDir);
                var cuePath = Path.Combine(gameDir, "My Game (USA).cue");
                var binPath = Path.Combine(discDir, "Track 01 [Rev A].bin");
                await File.WriteAllTextAsync(cuePath, "FILE \"Disc 1/Track 01 [Rev A].bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n");
                await File.WriteAllBytesAsync(binPath, new byte[] { 0xAA, 0xBB });

                var itemId = Guid.NewGuid();
                var itemIdStr = itemId.ToString("N");
                var mockItem = RomItem(cuePath, tags: Array.Empty<string>());
                mockItem.Object.Id = itemId;
                libraryManagerMock.Setup(l => l.GetItemById(itemId)).Returns(mockItem.Object);

                var listResult = Assert.IsType<OkObjectResult>(controller.ListRomFiles(itemIdStr, TestUser.Id.ToString("N")));
                var json = System.Text.Json.JsonSerializer.Serialize(listResult.Value);
                Assert.Contains($"/jellyfin/jellyemu/rom/{itemIdStr}/file/My%20Game%20%28USA%29.cue", json);
                Assert.Contains($"/jellyfin/jellyemu/rom/{itemIdStr}/file/Disc%201/Track%2001%20%5BRev%20A%5D.bin", json);

                var fileResult = Assert.IsType<FileStreamResult>(
                    controller.GetRomCompanionFile(itemIdStr, "Disc%201/Track%2001%20%5BRev%20A%5D.bin", TestUser.Id.ToString("N")));
                fileResult.FileStream.Dispose();
                controller.Request.Method = "HEAD";
                Assert.IsType<OkResult>(controller.GetRomCompanionFile(itemIdStr, "Disc%201/Track%2001%20%5BRev%20A%5D.bin", TestUser.Id.ToString("N"), cacheVersion: true));
                var version = controller.Response.Headers["X-Rom-Version"].ToString();
                Assert.Equal("2", controller.Response.Headers["X-Rom-Size"].ToString());
                await File.WriteAllBytesAsync(binPath, new byte[] { 0xAA, 0xBB, 0xCC });
                Assert.IsType<OkResult>(controller.GetRomCompanionFile(itemIdStr, "Disc%201/Track%2001%20%5BRev%20A%5D.bin", TestUser.Id.ToString("N"), cacheVersion: true));
                Assert.NotEqual(version, controller.Response.Headers["X-Rom-Version"].ToString());
                Assert.IsType<NotFoundResult>(controller.GetRomCompanionFile(itemIdStr, "../outside.bin", TestUser.Id.ToString("N"), cacheVersion: true));
            }
            finally
            {
                if (Directory.Exists(tempDir))
                {
                    Directory.Delete(tempDir, true);
                }
            }
        }

        [Fact]
        public void AllRomEndpoints_RequireAuthorizationAttribute()
        {
            var controllerType = typeof(JellyEmuRomController);
            foreach (var methodName in new[]
            {
                nameof(JellyEmuRomController.Rom),
                nameof(JellyEmuRomController.ListRomFiles),
                nameof(JellyEmuRomController.GetRomCompanionFile),
                nameof(JellyEmuRomController.DownloadZip),
            })
            {
                var method = controllerType.GetMethod(methodName);
                Assert.NotNull(method);
                var hasAuthorize = Attribute.IsDefined(method!, typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute));
                Assert.True(hasAuthorize, $"{methodName} must have [Authorize]");
            }
        }

        [Theory]
        [InlineData("anonymous")]
        [InlineData("hidden_with_spoofed_userId")]
        public async Task AllRomEndpoints_EnforceUserAuthorization(string scenario)
        {
            var (controller, libraryManagerMock, tempDir) = CreateController();
            try
            {
                var gameDir = Path.Combine(tempDir, "Game");
                Directory.CreateDirectory(gameDir);
                var romPath = Path.Combine(gameDir, "game.gba");
                await File.WriteAllBytesAsync(romPath, new byte[] { 0x01, 0x02 });

                var itemId = Guid.NewGuid();
                var visible = scenario != "hidden_with_spoofed_userId";
                var mockItem = RomItem(romPath, visible: visible, tags: new[] { "JellyEmu" });
                mockItem.Object.Id = itemId;
                libraryManagerMock.Setup(l => l.GetItemById(itemId)).Returns(mockItem.Object);

                if (scenario == "anonymous")
                {
                    controller.ControllerContext.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity());
                }

                var otherUserId = Guid.NewGuid().ToString("N");
                var idStr = itemId.ToString("N");

                Assert.IsType<NotFoundResult>(await controller.Rom(idStr, "game.gba", otherUserId));
                Assert.IsType<NotFoundResult>(controller.ListRomFiles(idStr, otherUserId));
                Assert.IsType<NotFoundResult>(controller.GetRomCompanionFile(idStr, "game.gba", otherUserId));
                Assert.IsType<NotFoundResult>(await controller.DownloadZip(idStr));
            }
            finally
            {
                if (Directory.Exists(tempDir))
                {
                    Directory.Delete(tempDir, true);
                }
            }
        }

        [Fact]
        public async Task Rom_AcceptsNameIdentifierClaimFallback()
        {
            var (controller, libraryManagerMock, tempDir) = CreateController();
            try
            {
                var romPath = Path.Combine(tempDir, "game.nes");
                await File.WriteAllBytesAsync(romPath, new byte[] { 0x4E, 0x45, 0x53, 0x1A });

                var itemId = Guid.NewGuid();
                var mockItem = RomItem(romPath, tags: Array.Empty<string>());
                libraryManagerMock.Setup(l => l.GetItemById(itemId)).Returns(mockItem.Object);

                controller.ControllerContext.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity(
                    new[] { new Claim(ClaimTypes.NameIdentifier, TestUser.Id.ToString()) }, "Test"));

                var fileResult = Assert.IsType<FileStreamResult>(await controller.Rom(itemId.ToString("N")));
                fileResult.FileStream.Dispose();
            }
            finally
            {
                if (Directory.Exists(tempDir))
                {
                    Directory.Delete(tempDir, true);
                }
            }
        }
    }
}
