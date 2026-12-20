using JellyEmu.Controllers;
using Xunit;

namespace JellyEmu.Tests
{
    public class StandaloneAchievementTests
    {
        [Theory]
        [InlineData("0123456789abcdefABCDEF0123456789", true)]
        [InlineData("4142", false)]
        [InlineData("0123456789abcdefABCDEF012345678g", false)]
        [InlineData("0123456789abcdefABCDEF012345678&", false)]
        [InlineData(null, false)]
        public void MediaHashRequiresFullRetroAchievementsIdentifier(string? hash, bool expected)
        {
            Assert.Equal(expected, JellyEmuRetroAchievementsController.IsAchievementMediaHash(hash));
        }

        [Theory]
        [InlineData(429, System.Text.Json.JsonValueKind.False, null, true)]
        [InlineData(503, System.Text.Json.JsonValueKind.False, null, true)]
        [InlineData(200, System.Text.Json.JsonValueKind.Undefined, null, true)]
        [InlineData(200, System.Text.Json.JsonValueKind.False, "invalid_credentials", true)]
        [InlineData(200, System.Text.Json.JsonValueKind.False, "invalid_achievement", false)]
        public void StandaloneAwardClassificationKeepsTransientFailures(int status, System.Text.Json.JsonValueKind replied, string? code, bool retryable)
        {
            Assert.Equal(retryable, JellyEmuRetroAchievementsController.IsRetryableAwardResponse(status, replied, code));
        }

        [Fact]
        public void LostReceiptCanBeConfirmedByAlreadyAwardedResponse()
        {
            Assert.True(JellyEmuRetroAchievementsController.IsAlreadyAwarded("User already has this achievement awarded."));
            Assert.False(JellyEmuRetroAchievementsController.IsAlreadyAwarded("Temporary service failure"));
        }

        [Fact]
        public void SoftcoreAwardMatchesOfficialRcheevosRequestFixture()
        {
            // Use the softcore case from rcheevos test_rc_api_runtime.c.
            var body = JellyEmuRetroAchievementsController.BuildStandaloneAwardRequest(
                1234, "Username", "API_TOKEN", "ABABCBCBDEDEFFFF");
            Assert.Equal("awardachievement", body["r"]);
            Assert.Equal("Username", body["u"]);
            Assert.Equal("API_TOKEN", body["t"]);
            Assert.Equal("1234", body["a"]);
            Assert.Equal("0", body["h"]);
            Assert.Equal("ABABCBCBDEDEFFFF", body["m"]);
            Assert.Equal("ed81d6ecf825f8cbe3ae1edace098892", body["v"]);
        }
    }
}

