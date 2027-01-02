using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Serialization;
using LiteDB;
using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace JellyEmu.Services
{
    public static class McpTiers
    {
        public const string Read = "read";
        public const string UserWrite = "user_write";
        public const string Admin = "admin";

        public static readonly HashSet<string> All = new(StringComparer.OrdinalIgnoreCase)
        {
            Read,
            UserWrite,
            Admin
        };
    }

    public class McpTokenRecord
    {
        [BsonId]
        public string Id { get; set; } = string.Empty;

        public string Name { get; set; } = string.Empty;

        public string UserId { get; set; } = string.Empty;

        public string TokenHash { get; set; } = string.Empty;

        public string TokenPrefix { get; set; } = string.Empty;

        public List<string> AllowedTiers { get; set; } = new() { McpTiers.Read };

        public List<string> DisabledTools { get; set; } = new();

        public DateTime CreatedAt { get; set; }

        public DateTime? LastUsedAt { get; set; }

        public DateTime? ExpiresAt { get; set; }

        public bool Revoked { get; set; }
    }

    public class McpTokenSummary
    {
        [JsonPropertyName("id")]
        public string Id { get; set; } = string.Empty;

        [JsonPropertyName("name")]
        public string Name { get; set; } = string.Empty;

        [JsonPropertyName("userId")]
        public string UserId { get; set; } = string.Empty;

        [JsonPropertyName("tokenPrefix")]
        public string TokenPrefix { get; set; } = string.Empty;

        [JsonPropertyName("allowedTiers")]
        public List<string> AllowedTiers { get; set; } = new();

        [JsonPropertyName("disabledTools")]
        public List<string> DisabledTools { get; set; } = new();

        [JsonPropertyName("createdAt")]
        public DateTime CreatedAt { get; set; }

        [JsonPropertyName("lastUsedAt")]
        public DateTime? LastUsedAt { get; set; }

        [JsonPropertyName("expiresAt")]
        public DateTime? ExpiresAt { get; set; }

        [JsonPropertyName("revoked")]
        public bool Revoked { get; set; }
    }

    public class JellyEmuMcpService
    {
        private const string TokenPrefixLiteral = "je_mcp_";
        private readonly string _connectionString;
        private readonly ILogger<JellyEmuMcpService> _logger;
        private static readonly object _dbLock = new();

        public JellyEmuMcpService(IApplicationPaths appPaths, ILogger<JellyEmuMcpService>? logger = null)
        {
            _logger = logger ?? NullLogger<JellyEmuMcpService>.Instance;
            var dbPath = Path.Combine(appPaths.DataPath, "jellyemu-mcp.litedb");
            _connectionString = $"Filename={dbPath};Connection=direct";
            EnsureIndexes();
        }

        private void EnsureIndexes()
        {
            try
            {
                lock (_dbLock)
                {
                    using var db = new LiteDatabase(_connectionString);
                    var col = db.GetCollection<McpTokenRecord>("McpTokens");
                    col.EnsureIndex(x => x.TokenHash);
                    col.EnsureIndex(x => x.UserId);
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "[JellyEmu MCP] Failed to initialize LiteDB token store.");
            }
        }

        public static string HashToken(string rawToken)
        {
            var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(rawToken ?? string.Empty));
            return Convert.ToHexString(bytes).ToLowerInvariant();
        }

        private static McpTokenSummary ToSummary(McpTokenRecord record) => new()
        {
            Id = record.Id,
            Name = record.Name,
            UserId = record.UserId,
            TokenPrefix = record.TokenPrefix,
            AllowedTiers = record.AllowedTiers ?? new List<string>(),
            DisabledTools = record.DisabledTools ?? new List<string>(),
            CreatedAt = record.CreatedAt,
            LastUsedAt = record.LastUsedAt,
            ExpiresAt = record.ExpiresAt,
            Revoked = record.Revoked
        };

        public List<McpTokenSummary> ListTokens()
        {
            lock (_dbLock)
            {
                using var db = new LiteDatabase(_connectionString);
                var col = db.GetCollection<McpTokenRecord>("McpTokens");
                return col.FindAll()
                    .OrderByDescending(t => t.CreatedAt)
                    .Select(ToSummary)
                    .ToList();
            }
        }

        public (McpTokenSummary summary, string plaintextToken) CreateToken(
            string name,
            string userId,
            IEnumerable<string>? allowedTiers = null,
            IEnumerable<string>? disabledTools = null,
            DateTime? expiresAt = null)
        {
            var cleanName = string.IsNullOrWhiteSpace(name) ? "MCP Token" : name.Trim();
            if (cleanName.Length > 80) cleanName = cleanName.Substring(0, 80);

            var tiers = (allowedTiers ?? new[] { McpTiers.Read })
                .Where(t => !string.IsNullOrWhiteSpace(t) && McpTiers.All.Contains(t.Trim()))
                .Select(t => t.Trim().ToLowerInvariant())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();

            if (tiers.Count == 0)
            {
                tiers.Add(McpTiers.Read);
            }

            var disabled = (disabledTools ?? Array.Empty<string>())
                .Where(t => !string.IsNullOrWhiteSpace(t))
                .Select(t => t.Trim())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();

            var secretBytes = RandomNumberGenerator.GetBytes(32);
            var plaintext = TokenPrefixLiteral + Convert.ToHexString(secretBytes).ToLowerInvariant();
            var hash = HashToken(plaintext);

            var record = new McpTokenRecord
            {
                Id = Guid.NewGuid().ToString("N"),
                Name = cleanName,
                UserId = (userId ?? string.Empty).Trim(),
                TokenHash = hash,
                TokenPrefix = plaintext.Substring(0, Math.Min(15, plaintext.Length)) + "...",
                AllowedTiers = tiers,
                DisabledTools = disabled,
                CreatedAt = DateTime.UtcNow,
                ExpiresAt = expiresAt,
                Revoked = false
            };

            lock (_dbLock)
            {
                using var db = new LiteDatabase(_connectionString);
                var col = db.GetCollection<McpTokenRecord>("McpTokens");
                col.Insert(record);
            }

            return (ToSummary(record), plaintext);
        }

        public bool RevokeToken(string id)
        {
            if (string.IsNullOrWhiteSpace(id)) return false;

            lock (_dbLock)
            {
                using var db = new LiteDatabase(_connectionString);
                var col = db.GetCollection<McpTokenRecord>("McpTokens");
                var record = col.FindById(id.Trim());
                if (record == null) return false;

                record.Revoked = true;
                col.Update(record);
                return true;
            }
        }

        public bool DeleteToken(string id)
        {
            if (string.IsNullOrWhiteSpace(id)) return false;

            lock (_dbLock)
            {
                using var db = new LiteDatabase(_connectionString);
                var col = db.GetCollection<McpTokenRecord>("McpTokens");
                return col.Delete(id.Trim());
            }
        }

        public McpTokenRecord? ValidateToken(string? rawToken)
        {
            if (string.IsNullOrWhiteSpace(rawToken) || !rawToken.StartsWith(TokenPrefixLiteral, StringComparison.Ordinal))
                return null;

            var candidateHash = HashToken(rawToken.Trim());
            var candidateBytes = Encoding.UTF8.GetBytes(candidateHash);

            lock (_dbLock)
            {
                using var db = new LiteDatabase(_connectionString);
                var col = db.GetCollection<McpTokenRecord>("McpTokens");
                var candidates = col.Find(x => !x.Revoked).ToList();

                foreach (var record in candidates)
                {
                    if (string.IsNullOrEmpty(record.TokenHash)) continue;
                    var storedBytes = Encoding.UTF8.GetBytes(record.TokenHash);
                    if (storedBytes.Length == candidateBytes.Length &&
                        CryptographicOperations.FixedTimeEquals(storedBytes, candidateBytes))
                    {
                        if (record.ExpiresAt.HasValue && record.ExpiresAt.Value <= DateTime.UtcNow)
                            return null;

                        record.LastUsedAt = DateTime.UtcNow;
                        col.Update(record);
                        return record;
                    }
                }
            }

            return null;
        }

        public static bool IsToolAllowed(McpTokenRecord token, string toolName, string requiredTier)
        {
            if (token == null || token.Revoked) return false;
            if (token.DisabledTools != null && token.DisabledTools.Contains(toolName, StringComparer.OrdinalIgnoreCase))
                return false;

            return token.AllowedTiers != null && token.AllowedTiers.Contains(requiredTier, StringComparer.OrdinalIgnoreCase);
        }
    }
}
