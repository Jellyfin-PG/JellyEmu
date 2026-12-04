using System;
using System.IO;
using JellyEmu.Services;
using MediaBrowser.Common.Configuration;
using Moq;
using Xunit;

namespace JellyEmu.Tests
{
    public class SaveShareTests : IDisposable
    {
        private readonly string _tempDir;
        private readonly Mock<IApplicationPaths> _appPaths;

        public SaveShareTests()
        {
            _tempDir = Path.Combine(Path.GetTempPath(), "jellyemu_share_test_" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(_tempDir);
            _appPaths = new Mock<IApplicationPaths>();
            _appPaths.Setup(p => p.DataPath).Returns(_tempDir);
        }

        public void Dispose()
        {
            try
            {
                if (Directory.Exists(_tempDir))
                    Directory.Delete(_tempDir, true);
            }
            catch { }
        }

        [Fact]
        public void Create_Get_And_Revoke_Share_Lifecycle()
        {
            var svc = new JellyEmuSaveShareService(_appPaths.Object);
            var userId = Guid.NewGuid().ToString("N");
            var itemId = Guid.NewGuid().ToString("N");

            Assert.Null(svc.GetShareForSlot(userId, itemId, 1));

            var rec = svc.CreateOrGetShare(userId, itemId, 1, "Super Mario World", "snes");
            Assert.True(rec.IsActive);
            Assert.False(string.IsNullOrWhiteSpace(rec.Id));

            // Idempotent when already active
            var rec2 = svc.CreateOrGetShare(userId, itemId, 1, "Super Mario World", "snes");
            Assert.Equal(rec.Id, rec2.Id);

            // Public token lookup succeeds while active
            var active = svc.GetActiveShareByToken(rec.Id);
            Assert.NotNull(active);
            Assert.Equal(1, active!.Slot);

            // Revoking removes active share immediately
            Assert.True(svc.RevokeShare(userId, itemId, 1));
            Assert.Null(svc.GetShareForSlot(userId, itemId, 1));
            Assert.Null(svc.GetActiveShareByToken(rec.Id));
        }
    }
}
