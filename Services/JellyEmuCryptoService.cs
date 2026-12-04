using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.Logging;
using Org.BouncyCastle.Crypto;
using Org.BouncyCastle.Crypto.Agreement;
using Org.BouncyCastle.Crypto.Generators;
using Org.BouncyCastle.Crypto.Kems;
using Org.BouncyCastle.Crypto.Parameters;
using Org.BouncyCastle.Security;

namespace JellyEmu.Services
{
    /// <summary>
    /// Hybrid Classic + Post-Quantum encryption service for non-binary plugin secrets and user data.
    /// Combines X25519 (classic ECDH) + ML-KEM-1024 (NIST FIPS 203 post-quantum KEM) via HKDF-SHA512
    /// to derive per-payload AES-256-GCM keys with context-bound Additional Authenticated Data (AAD).
    /// Master private keys at rest are wrapped using Argon2id + AES-256-GCM.
    /// </summary>
    public class JellyEmuCryptoService
    {
        public const string EnvelopePrefix = "JEENCv1:";
        private const int X25519KeySize = 32;
        private const int NonceSize = 12;
        private const int TagSize = 16;

        private readonly string _keysDir;
        private readonly string _kekPath;
        private readonly string _masterKeyPath;
        private readonly ILogger<JellyEmuCryptoService>? _logger;
        private readonly object _lock = new();
        private readonly SecureRandom _bcRandom = new();

        private X25519PublicKeyParameters? _x25519Pub;
        private X25519PrivateKeyParameters? _x25519Priv;
        private MLKemPublicKeyParameters? _mlKemPub;
        private MLKemPrivateKeyParameters? _mlKemPriv;
        private bool _initialized;

        public JellyEmuCryptoService(IApplicationPaths appPaths, ILogger<JellyEmuCryptoService>? logger = null)
            : this(Path.Combine(appPaths.DataPath, "jellyemu-keys"), logger)
        {
        }

        public JellyEmuCryptoService(string keysDirectory, ILogger<JellyEmuCryptoService>? logger = null)
        {
            _keysDir = keysDirectory;
            _kekPath = Path.Combine(_keysDir, "master.kek");
            _masterKeyPath = Path.Combine(_keysDir, "master.key.json");
            _logger = logger;
        }

        public static bool IsProtected(string? value)
            => !string.IsNullOrEmpty(value) && value.StartsWith(EnvelopePrefix, StringComparison.Ordinal);

        public string Protect(string? plaintext, string context)
        {
            if (string.IsNullOrEmpty(plaintext)) return plaintext ?? string.Empty;
            if (IsProtected(plaintext)) return plaintext;

            EnsureInitialized();

            // 1. Ephemeral X25519 key agreement (classic)
            var ephGen = new X25519KeyPairGenerator();
            ephGen.Init(new X25519KeyGenerationParameters(_bcRandom));
            var ephPair = ephGen.GenerateKeyPair();
            var ephPubBytes = ((X25519PublicKeyParameters)ephPair.Public).GetEncoded();

            var agreement = new X25519Agreement();
            agreement.Init(ephPair.Private);
            var ssClassic = new byte[agreement.AgreementSize];
            agreement.CalculateAgreement(_x25519Pub!, ssClassic, 0);

            // 2. ML-KEM-1024 encapsulation (post-quantum NIST FIPS 203)
            var encapsulator = new MLKemEncapsulator(MLKemParameters.ml_kem_1024);
            encapsulator.Init(new ParametersWithRandom(_mlKemPub!, _bcRandom));
            var mlKemCt = new byte[encapsulator.EncapsulationLength];
            var ssPqc = new byte[encapsulator.SecretLength];
            encapsulator.Encapsulate(mlKemCt, 0, mlKemCt.Length, ssPqc, 0, ssPqc.Length);

            // 3. Combine both shared secrets with HKDF-SHA512
            var nonce = RandomNumberGenerator.GetBytes(NonceSize);
            var ikm = new byte[ssClassic.Length + ssPqc.Length];
            Buffer.BlockCopy(ssClassic, 0, ikm, 0, ssClassic.Length);
            Buffer.BlockCopy(ssPqc, 0, ikm, ssClassic.Length, ssPqc.Length);

            var aadBytes = Encoding.UTF8.GetBytes(context ?? string.Empty);
            var infoBytes = Encoding.UTF8.GetBytes($"JellyEmu-Hybrid-PQC-v1|{context ?? string.Empty}");
            var aesKey = HKDF.DeriveKey(HashAlgorithmName.SHA512, ikm, 32, nonce, infoBytes);

            CryptographicOperations.ZeroMemory(ssClassic);
            CryptographicOperations.ZeroMemory(ssPqc);
            CryptographicOperations.ZeroMemory(ikm);

            // 4. AES-256-GCM authenticated encryption
            var plainBytes = Encoding.UTF8.GetBytes(plaintext);
            var cipherBytes = new byte[plainBytes.Length];
            var tagBytes = new byte[TagSize];

            using (var aes = new AesGcm(aesKey, TagSize))
            {
                aes.Encrypt(nonce, plainBytes, cipherBytes, tagBytes, aadBytes);
            }
            CryptographicOperations.ZeroMemory(aesKey);

            // Envelope: [2-byte mlKemCtLen LE][ephemeralX25519Pub(32)][mlKemCt][nonce(12)][tag(16)][ciphertext]
            var envelope = new byte[2 + X25519KeySize + mlKemCt.Length + NonceSize + TagSize + cipherBytes.Length];
            BitConverter.TryWriteBytes(envelope.AsSpan(0, 2), (ushort)mlKemCt.Length);
            var offset = 2;
            Buffer.BlockCopy(ephPubBytes, 0, envelope, offset, X25519KeySize);
            offset += X25519KeySize;
            Buffer.BlockCopy(mlKemCt, 0, envelope, offset, mlKemCt.Length);
            offset += mlKemCt.Length;
            Buffer.BlockCopy(nonce, 0, envelope, offset, NonceSize);
            offset += NonceSize;
            Buffer.BlockCopy(tagBytes, 0, envelope, offset, TagSize);
            offset += TagSize;
            Buffer.BlockCopy(cipherBytes, 0, envelope, offset, cipherBytes.Length);

            return EnvelopePrefix + Convert.ToBase64String(envelope);
        }

        public string Unprotect(string? value, string context)
        {
            if (string.IsNullOrEmpty(value)) return value ?? string.Empty;
            if (!IsProtected(value)) return value; // Legacy plaintext passthrough

            EnsureInitialized();

            var raw = Convert.FromBase64String(value.Substring(EnvelopePrefix.Length));
            if (raw.Length < 2 + X25519KeySize + NonceSize + TagSize)
            {
                throw new CryptographicException("Invalid JellyEmu encrypted envelope length.");
            }

            int kemCtLen = BitConverter.ToUInt16(raw, 0);
            int minLen = 2 + X25519KeySize + kemCtLen + NonceSize + TagSize;
            if (raw.Length < minLen)
            {
                throw new CryptographicException("Truncated JellyEmu encrypted envelope.");
            }

            var offset = 2;
            var ephPubBytes = new byte[X25519KeySize];
            Buffer.BlockCopy(raw, offset, ephPubBytes, 0, X25519KeySize);
            offset += X25519KeySize;

            var mlKemCt = new byte[kemCtLen];
            Buffer.BlockCopy(raw, offset, mlKemCt, 0, kemCtLen);
            offset += kemCtLen;

            var nonce = new byte[NonceSize];
            Buffer.BlockCopy(raw, offset, nonce, 0, NonceSize);
            offset += NonceSize;

            var tagBytes = new byte[TagSize];
            Buffer.BlockCopy(raw, offset, tagBytes, 0, TagSize);
            offset += TagSize;

            var cipherLen = raw.Length - offset;
            var cipherBytes = new byte[cipherLen];
            Buffer.BlockCopy(raw, offset, cipherBytes, 0, cipherLen);

            // 1. Recover classic X25519 shared secret
            var ephPub = new X25519PublicKeyParameters(ephPubBytes, 0);
            var agreement = new X25519Agreement();
            agreement.Init(_x25519Priv!);
            var ssClassic = new byte[agreement.AgreementSize];
            agreement.CalculateAgreement(ephPub, ssClassic, 0);

            // 2. Decapsulate ML-KEM-1024 shared secret
            var decapsulator = new MLKemDecapsulator(MLKemParameters.ml_kem_1024);
            decapsulator.Init(_mlKemPriv!);
            var ssPqc = new byte[decapsulator.SecretLength];
            decapsulator.Decapsulate(mlKemCt, 0, mlKemCt.Length, ssPqc, 0, ssPqc.Length);

            // 3. Re-derive AES-256-GCM key via HKDF-SHA512
            var ikm = new byte[ssClassic.Length + ssPqc.Length];
            Buffer.BlockCopy(ssClassic, 0, ikm, 0, ssClassic.Length);
            Buffer.BlockCopy(ssPqc, 0, ikm, ssClassic.Length, ssPqc.Length);

            var aadBytes = Encoding.UTF8.GetBytes(context ?? string.Empty);
            var infoBytes = Encoding.UTF8.GetBytes($"JellyEmu-Hybrid-PQC-v1|{context ?? string.Empty}");
            var aesKey = HKDF.DeriveKey(HashAlgorithmName.SHA512, ikm, 32, nonce, infoBytes);

            CryptographicOperations.ZeroMemory(ssClassic);
            CryptographicOperations.ZeroMemory(ssPqc);
            CryptographicOperations.ZeroMemory(ikm);

            var plainBytes = new byte[cipherLen];
            using (var aes = new AesGcm(aesKey, TagSize))
            {
                aes.Decrypt(nonce, cipherBytes, tagBytes, plainBytes, aadBytes);
            }
            CryptographicOperations.ZeroMemory(aesKey);

            return Encoding.UTF8.GetString(plainBytes);
        }

        private void EnsureInitialized()
        {
            if (_initialized) return;
            lock (_lock)
            {
                if (_initialized) return;
                Directory.CreateDirectory(_keysDir);

                if (File.Exists(_masterKeyPath) && File.Exists(_kekPath))
                {
                    LoadMasterKeys();
                }
                else
                {
                    GenerateAndPersistMasterKeys();
                }

                _initialized = true;
            }
        }

        private void GenerateAndPersistMasterKeys()
        {
            var kekSecret = RandomNumberGenerator.GetBytes(32);
            File.WriteAllBytes(_kekPath, kekSecret);
            RestrictFilePermissions(_kekPath);

            // Generate X25519 master keypair
            var xGen = new X25519KeyPairGenerator();
            xGen.Init(new X25519KeyGenerationParameters(_bcRandom));
            var xPair = xGen.GenerateKeyPair();
            _x25519Pub = (X25519PublicKeyParameters)xPair.Public;
            _x25519Priv = (X25519PrivateKeyParameters)xPair.Private;

            // Generate ML-KEM-1024 master keypair
            var mGen = new MLKemKeyPairGenerator();
            mGen.Init(new MLKemKeyGenerationParameters(_bcRandom, MLKemParameters.ml_kem_1024));
            var mPair = mGen.GenerateKeyPair();
            _mlKemPub = (MLKemPublicKeyParameters)mPair.Public;
            _mlKemPriv = (MLKemPrivateKeyParameters)mPair.Private;

            var xPubBytes = _x25519Pub.GetEncoded();
            var xPrivBytes = _x25519Priv.GetEncoded();
            var mPubBytes = _mlKemPub.GetEncoded();
            var mPrivBytes = _mlKemPriv.GetEncoded();

            // Pack private keys: [4-byte xPrivLen][xPriv][mPriv]
            var privPlain = new byte[4 + xPrivBytes.Length + mPrivBytes.Length];
            BitConverter.TryWriteBytes(privPlain.AsSpan(0, 4), xPrivBytes.Length);
            Buffer.BlockCopy(xPrivBytes, 0, privPlain, 4, xPrivBytes.Length);
            Buffer.BlockCopy(mPrivBytes, 0, privPlain, 4 + xPrivBytes.Length, mPrivBytes.Length);

            var argonSalt = RandomNumberGenerator.GetBytes(16);
            var wrapKey = DeriveArgon2Key(kekSecret, argonSalt);
            var wrapNonce = RandomNumberGenerator.GetBytes(NonceSize);
            var wrapCipher = new byte[privPlain.Length];
            var wrapTag = new byte[TagSize];
            using (var aes = new AesGcm(wrapKey, TagSize))
            {
                aes.Encrypt(wrapNonce, privPlain, wrapCipher, wrapTag, Encoding.UTF8.GetBytes("JellyEmu-MasterKey-v1"));
            }

            CryptographicOperations.ZeroMemory(kekSecret);
            CryptographicOperations.ZeroMemory(wrapKey);
            CryptographicOperations.ZeroMemory(privPlain);

            var wrappedBlob = new byte[NonceSize + TagSize + wrapCipher.Length];
            Buffer.BlockCopy(wrapNonce, 0, wrappedBlob, 0, NonceSize);
            Buffer.BlockCopy(wrapTag, 0, wrappedBlob, NonceSize, TagSize);
            Buffer.BlockCopy(wrapCipher, 0, wrappedBlob, NonceSize + TagSize, wrapCipher.Length);

            var record = new MasterKeyRecord
            {
                Version = 1,
                Algorithm = "X25519+ML-KEM-1024+AES-256-GCM+HKDF-SHA512+Argon2id",
                X25519PublicKey = Convert.ToBase64String(xPubBytes),
                MLKem1024PublicKey = Convert.ToBase64String(mPubBytes),
                Argon2Salt = Convert.ToBase64String(argonSalt),
                WrappedPrivateKeys = Convert.ToBase64String(wrappedBlob)
            };

            File.WriteAllText(_masterKeyPath, JsonSerializer.Serialize(record, new JsonSerializerOptions { WriteIndented = true }));
            RestrictFilePermissions(_masterKeyPath);
            _logger?.LogInformation("[JellyEmu] Generated new Hybrid X25519 + ML-KEM-1024 keyring at {Path}", _keysDir);
        }

        private void LoadMasterKeys()
        {
            var json = File.ReadAllText(_masterKeyPath);
            var record = JsonSerializer.Deserialize<MasterKeyRecord>(json)
                ?? throw new CryptographicException("Corrupt JellyEmu master key record.");

            var kekSecret = File.ReadAllBytes(_kekPath);
            var argonSalt = Convert.FromBase64String(record.Argon2Salt);
            var wrapKey = DeriveArgon2Key(kekSecret, argonSalt);
            CryptographicOperations.ZeroMemory(kekSecret);

            var wrapped = Convert.FromBase64String(record.WrappedPrivateKeys);
            var wrapNonce = wrapped.AsSpan(0, NonceSize).ToArray();
            var wrapTag = wrapped.AsSpan(NonceSize, TagSize).ToArray();
            var wrapCipher = wrapped.AsSpan(NonceSize + TagSize).ToArray();
            var privPlain = new byte[wrapCipher.Length];

            using (var aes = new AesGcm(wrapKey, TagSize))
            {
                aes.Decrypt(wrapNonce, wrapCipher, wrapTag, privPlain, Encoding.UTF8.GetBytes("JellyEmu-MasterKey-v1"));
            }
            CryptographicOperations.ZeroMemory(wrapKey);

            int xPrivLen = BitConverter.ToInt32(privPlain, 0);
            var xPrivBytes = new byte[xPrivLen];
            var mPrivBytes = new byte[privPlain.Length - 4 - xPrivLen];
            Buffer.BlockCopy(privPlain, 4, xPrivBytes, 0, xPrivLen);
            Buffer.BlockCopy(privPlain, 4 + xPrivLen, mPrivBytes, 0, mPrivBytes.Length);
            CryptographicOperations.ZeroMemory(privPlain);

            _x25519Pub = new X25519PublicKeyParameters(Convert.FromBase64String(record.X25519PublicKey), 0);
            _x25519Priv = new X25519PrivateKeyParameters(xPrivBytes, 0);
            _mlKemPub = MLKemPublicKeyParameters.FromEncoding(MLKemParameters.ml_kem_1024, Convert.FromBase64String(record.MLKem1024PublicKey));
            _mlKemPriv = MLKemPrivateKeyParameters.FromEncoding(MLKemParameters.ml_kem_1024, mPrivBytes);
        }

        private static byte[] DeriveArgon2Key(byte[] secret, byte[] salt)
        {
            var builder = new Argon2Parameters.Builder(Argon2Parameters.Argon2id)
                .WithVersion(Argon2Parameters.Version13)
                .WithIterations(3)
                .WithMemoryAsKB(16384)
                .WithParallelism(1)
                .WithSalt(salt);
            var gen = new Argon2BytesGenerator();
            gen.Init(builder.Build());
            var output = new byte[32];
            gen.GenerateBytes(secret, output, 0, output.Length);
            return output;
        }

        private static void RestrictFilePermissions(string path)
        {
            try
            {
                if (!OperatingSystem.IsWindows())
                {
                    File.SetUnixFileMode(path, UnixFileMode.UserRead | UnixFileMode.UserWrite);
                }
            }
            catch
            {
                // Ignore if filesystem does not support Unix mode
            }
        }

        private sealed class MasterKeyRecord
        {
            public int Version { get; set; }
            public string Algorithm { get; set; } = string.Empty;
            public string X25519PublicKey { get; set; } = string.Empty;
            public string MLKem1024PublicKey { get; set; } = string.Empty;
            public string Argon2Salt { get; set; } = string.Empty;
            public string WrappedPrivateKeys { get; set; } = string.Empty;
        }
    }
}
