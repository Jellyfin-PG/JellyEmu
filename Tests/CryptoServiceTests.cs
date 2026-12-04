using System;
using System.IO;
using System.Security.Cryptography;
using JellyEmu.Services;
using Xunit;

namespace JellyEmu.Tests
{
    public class CryptoServiceTests : IDisposable
    {
        private readonly string _tempDir;

        public CryptoServiceTests()
        {
            _tempDir = Path.Combine(Path.GetTempPath(), "jellyemu_crypto_test_" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(_tempDir);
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
        public void Protect_And_Unprotect_RoundTrips_Across_Restart()
        {
            string cipher;
            {
                var crypto1 = new JellyEmuCryptoService(_tempDir);
                cipher = crypto1.Protect("super-secret-igdb-token", "config:IgdbClientSecret");
            }

            Assert.StartsWith(JellyEmuCryptoService.EnvelopePrefix, cipher, StringComparison.Ordinal);
            Assert.DoesNotContain("super-secret-igdb-token", cipher, StringComparison.Ordinal);

            // Re-instantiate from persisted keyring on disk
            var crypto2 = new JellyEmuCryptoService(_tempDir);
            var plain = crypto2.Unprotect(cipher, "config:IgdbClientSecret");
            Assert.Equal("super-secret-igdb-token", plain);
        }

        [Fact]
        public void Unprotect_Fails_When_Context_AAD_Mismatches()
        {
            var crypto = new JellyEmuCryptoService(_tempDir);
            var cipher = crypto.Protect("user-pref-value", "prefs:userA:global::shader");

            Assert.ThrowsAny<CryptographicException>(() =>
                crypto.Unprotect(cipher, "prefs:userB:global::shader"));
        }

        [Fact]
        public void Unprotect_Passes_Through_Legacy_Plaintext()
        {
            var crypto = new JellyEmuCryptoService(_tempDir);
            Assert.Equal("legacy-plaintext-key", crypto.Unprotect("legacy-plaintext-key", "config:RawgApiKey"));
            Assert.Equal(string.Empty, crypto.Unprotect(string.Empty, "config:RawgApiKey"));
        }
    }
}
