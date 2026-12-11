using System.Security.Claims;
using JellyEmu.Controllers;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Moq;
using Xunit;

namespace JellyEmu.Tests
{
    public class OfflineControllerTests
    {
        [Fact]
        public void RuntimeFiles_IncludeCommonFilesAndSelectedCoreOnly()
        {
            var root = Directory.CreateTempSubdirectory().FullName;
            Directory.CreateDirectory(Path.Join(root, "cores"));
            try
            {
                foreach (var file in new[] { "loader.js", ".version", "cores/genesis_plus_gx-wasm.data",
                    "cores/genesis_plus_gx-thread-wasm.data", "cores/genesis_plus_gx.json", "cores/snes9x-wasm.data" })
                    File.WriteAllText(Path.Join(root, file), "asset");
                Assert.Equal(new[] { "cores/genesis_plus_gx-thread-wasm.data", "cores/genesis_plus_gx-wasm.data",
                    "cores/genesis_plus_gx.json", "loader.js" },
                    JellyEmuOfflineController.GetRuntimeFiles(root, "genesis_plus_gx"));
            }
            finally { Directory.Delete(root, true); }
        }

        [Fact]
        public void DownloadManifest_RejectsAnotherUsersIdBeforeReadingLibrary()
        {
            var controller = new JellyEmuOfflineController(null!, null!, null!, null!, null!, null!, null!, null!)
            {
                ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
            };
            Assert.IsType<ForbidResult>(controller.DownloadManifest(Guid.NewGuid().ToString("N"),
                Guid.NewGuid().ToString("N"), null));
        }

        [Fact]
        public void DownloadManifest_RejectsAnItemOutsideTheUsersAccess()
        {
            var itemId = Guid.NewGuid();
            var userId = Guid.NewGuid().ToString("N");
            var library = new Mock<ILibraryManager>();
            var item = new Mock<BaseItem>();
            item.Setup(game => game.Path).Returns("/roms/genesis/Game.bin");
            library.Setup(manager => manager.GetItemById(itemId)).Returns(item.Object);
            // An authenticated identity without an accessible Jellyfin user still fails the item check.
            var users = new Mock<IUserManager>();
            using var services = new ServiceCollection().AddSingleton(users.Object).BuildServiceProvider();
            var controller = new JellyEmuOfflineController(library.Object, null!, null!, null!, null!, null!, null!, users.Object)
            {
                ControllerContext = new ControllerContext
                {
                    HttpContext = new DefaultHttpContext
                    {
                        RequestServices = services,
                        User = new ClaimsPrincipal(new ClaimsIdentity([new Claim("Jellyfin-UserId", userId)], "Test"))
                    }
                }
            };

            Assert.IsType<NotFoundResult>(controller.DownloadManifest(itemId.ToString("N"), userId, null));
        }
    }
}
