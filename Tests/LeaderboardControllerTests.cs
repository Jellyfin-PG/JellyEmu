using System;
using System.IO;
using System.Net.Http;
using System.Security.Claims;
using System.Text.Json;
using JellyEmu.Controllers;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;
using JellyfinUser = Jellyfin.Database.Implementations.Entities.User;

namespace JellyEmu.Tests
{
    public class LeaderboardControllerTests
    {
        private static readonly JellyfinUser UserOne = new("Alice", "default", "default");
        private static readonly JellyfinUser UserTwo = new("Bob", "default", "default");

        private static (JellyEmuLeaderboardController controller, string tempDir) CreateController(Guid callerUserId)
        {
            var tempDir = Path.Combine(Path.GetTempPath(), "je_lb_test_" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(tempDir);

            var libraryManagerMock = new Mock<ILibraryManager>();
            var appPathsMock = new Mock<IApplicationPaths>();
            appPathsMock.Setup(a => a.PluginConfigurationsPath).Returns(tempDir);
            appPathsMock.Setup(a => a.DataPath).Returns(tempDir);

            var httpClientFactoryMock = new Mock<IHttpClientFactory>();
            var userManagerMock = new Mock<IUserManager>();
            userManagerMock.Setup(u => u.GetUserById(UserOne.Id)).Returns(UserOne);
            userManagerMock.Setup(u => u.GetUserById(UserTwo.Id)).Returns(UserTwo);

            var controller = new JellyEmuLeaderboardController(
                libraryManagerMock.Object,
                appPathsMock.Object,
                NullLogger<JellyEmuLeaderboardController>.Instance,
                null!,
                null!,
                httpClientFactoryMock.Object,
                userManagerMock.Object);

            SetCaller(controller, callerUserId);
            return (controller, tempDir);
        }

        private static void SetCaller(ControllerBase controller, Guid callerUserId)
        {
            controller.ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(
                        new[] { new Claim("Jellyfin-UserId", callerUserId.ToString()) }, "Test"))
                }
            };
        }

        [Fact]
        public void SubmitScore_ReturnsForbid_WhenCallerMismatchesUserId()
        {
            var (controller, tempDir) = CreateController(UserOne.Id);
            try
            {
                var itemId = Guid.NewGuid().ToString("N");
                var result = controller.SubmitScore(itemId, UserTwo.Id.ToString("N"), new JellyEmuLeaderboardController.SubmitLeaderboardScoreRequest
                {
                    LeaderboardId = 1001,
                    Score = 5000
                });

                Assert.IsType<ForbidResult>(result);
            }
            finally
            {
                try { Directory.Delete(tempDir, true); } catch { }
            }
        }

        [Fact]
        public void SubmitScore_TracksBestScorePerUserAndRanksCrossUser()
        {
            var (controller, tempDir) = CreateController(UserOne.Id);
            try
            {
                var itemId = Guid.NewGuid().ToString("N");

                // Alice posts 1000 then 2500 then 1500 (highest wins -> best stays 2500)
                controller.SubmitScore(itemId, UserOne.Id.ToString("N"), new JellyEmuLeaderboardController.SubmitLeaderboardScoreRequest
                {
                    LeaderboardId = 42,
                    BoardTitle = "High Score",
                    Format = "SCORE",
                    LowerIsBetter = false,
                    Score = 1000,
                    Core = "dolphin"
                });
                var aliceBetter = controller.SubmitScore(itemId, UserOne.Id.ToString("N"), new JellyEmuLeaderboardController.SubmitLeaderboardScoreRequest
                {
                    LeaderboardId = 42,
                    BoardTitle = "High Score",
                    Format = "SCORE",
                    LowerIsBetter = false,
                    Score = 2500,
                    Core = "dolphin"
                }) as OkObjectResult;
                var aliceLower = controller.SubmitScore(itemId, UserOne.Id.ToString("N"), new JellyEmuLeaderboardController.SubmitLeaderboardScoreRequest
                {
                    LeaderboardId = 42,
                    BoardTitle = "High Score",
                    Format = "SCORE",
                    LowerIsBetter = false,
                    Score = 1500,
                    Core = "dolphin"
                }) as OkObjectResult;

                Assert.NotNull(aliceBetter);
                Assert.NotNull(aliceLower);

                using (var doc = JsonDocument.Parse(JsonSerializer.Serialize(aliceLower!.Value)))
                {
                    Assert.False(doc.RootElement.GetProperty("isNewBest").GetBoolean());
                    Assert.Equal(2500, doc.RootElement.GetProperty("score").GetInt64());
                }

                // Bob posts 4000 -> Bob is rank #1, Alice is rank #2
                SetCaller(controller, UserTwo.Id);
                controller.SubmitScore(itemId, UserTwo.Id.ToString("N"), new JellyEmuLeaderboardController.SubmitLeaderboardScoreRequest
                {
                    LeaderboardId = 42,
                    BoardTitle = "High Score",
                    Format = "SCORE",
                    LowerIsBetter = false,
                    Score = 4000,
                    Core = "dolphin"
                });

                var listRes = controller.GetGameLeaderboards(itemId) as OkObjectResult;
                Assert.NotNull(listRes);
                using var listDoc = JsonDocument.Parse(JsonSerializer.Serialize(listRes!.Value));
                var boards = listDoc.RootElement.GetProperty("leaderboards");
                Assert.Equal(1, boards.GetArrayLength());
                var entries = boards[0].GetProperty("entries");
                Assert.Equal(2, entries.GetArrayLength());
                Assert.Equal("Bob", entries[0].GetProperty("username").GetString());
                Assert.Equal(1, entries[0].GetProperty("rank").GetInt32());
                Assert.Equal("Alice", entries[1].GetProperty("username").GetString());
                Assert.Equal(2, entries[1].GetProperty("rank").GetInt32());
            }
            finally
            {
                try { Directory.Delete(tempDir, true); } catch { }
            }
        }

        [Fact]
        public void FormatScore_FormatsTimeScoreAndValue()
        {
            Assert.Equal("1:00.00", JellyEmuLeaderboardController.FormatScore(3600, "TIME"));
            Assert.Equal("12,345 pts", JellyEmuLeaderboardController.FormatScore(12345, "SCORE"));
            Assert.Equal("9,876", JellyEmuLeaderboardController.FormatScore(9876, "VALUE"));
        }
    }
}
