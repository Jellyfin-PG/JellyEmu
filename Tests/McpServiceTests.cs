using JellyEmu.Services;
using MediaBrowser.Common.Configuration;
using Moq;
using Xunit;

namespace JellyEmu.Tests
{
    public class McpServiceTests : IDisposable
    {
        private readonly string _tempDir;
        private readonly JellyEmuMcpService _service;

        public McpServiceTests()
        {
            _tempDir = Path.Combine(Path.GetTempPath(), $"jellyemu-mcp-test-{Guid.NewGuid():N}");
            Directory.CreateDirectory(_tempDir);

            var appPaths = new Mock<IApplicationPaths>();
            appPaths.Setup(p => p.DataPath).Returns(_tempDir);
            _service = new JellyEmuMcpService(appPaths.Object);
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
        public void McpServer_DefaultsToDisabled()
        {
            var cfg = new PluginConfiguration();
            Assert.False(cfg.EnableMcpServer);
        }

        [Fact]
        public void CreateAndValidateToken_WorksAndNeverStoresPlaintext()
        {
            var (summary, plaintext) = _service.CreateToken(
                "Claude Desktop",
                "user123",
                new[] { McpTiers.Read });

            Assert.StartsWith("je_mcp_", plaintext);
            Assert.NotEqual(plaintext, summary.TokenPrefix);

            var validated = _service.ValidateToken(plaintext);
            Assert.NotNull(validated);
            Assert.Equal("user123", validated!.UserId);
            Assert.NotEqual(plaintext, validated.TokenHash);
            Assert.NotNull(validated.LastUsedAt);
        }

        [Fact]
        public void RevokeToken_PreventsValidation()
        {
            var (summary, plaintext) = _service.CreateToken("Temp", "user123");
            Assert.NotNull(_service.ValidateToken(plaintext));

            Assert.True(_service.RevokeToken(summary.Id));
            Assert.Null(_service.ValidateToken(plaintext));
        }

        [Fact]
        public void IsToolAllowed_RespectsTiersAndDisabledTools()
        {
            var token = new McpTokenRecord
            {
                AllowedTiers = new List<string> { McpTiers.Read },
                DisabledTools = new List<string> { "get_preferences" },
                Revoked = false
            };

            Assert.True(JellyEmuMcpService.IsToolAllowed(token, "get_server_health", McpTiers.Read));
            Assert.False(JellyEmuMcpService.IsToolAllowed(token, "get_preferences", McpTiers.Read));
            Assert.False(JellyEmuMcpService.IsToolAllowed(token, "set_preferences", McpTiers.UserWrite));
            Assert.False(JellyEmuMcpService.IsToolAllowed(token, "set_active_bios", McpTiers.Admin));

            token.Revoked = true;
            Assert.False(JellyEmuMcpService.IsToolAllowed(token, "get_server_health", McpTiers.Read));
        }

        [Theory]
        [InlineData("token", true)]
        [InlineData("raConnectToken", true)]
        [InlineData("apiKey", true)]
        [InlineData("clientSecret", true)]
        [InlineData("password", true)]
        [InlineData("showFps", false)]
        [InlineData("avatarPreset", false)]
        [InlineData("volume", false)]
        public void IsSensitivePreferenceKey_DetectsCredentialKeys(string key, bool expected)
        {
            Assert.Equal(expected, JellyEmu.Controllers.JellyEmuMcpController.IsSensitivePreferenceKey(key));
        }

        [Fact]
        public void Dreamcast_IsEjsSupported()
        {
            Assert.True(PlatformResolver.IsEjsSupported("Dreamcast"));
            Assert.False(PlatformResolver.IsUnsupportedPlatform("Dreamcast"));
        }
    }
}
