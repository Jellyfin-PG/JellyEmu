using System;
using System.IO;
using System.Security.Cryptography;
using LiteDB;
using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace JellyEmu.Services
{
    public class SaveShareRecord
    {
        public string Id { get; set; } = string.Empty; // URL-safe share token
        public string UserId { get; set; } = string.Empty;
        public string ItemId { get; set; } = string.Empty;
        public int Slot { get; set; }
        public string GameName { get; set; } = string.Empty;
        public string Platform { get; set; } = string.Empty;
        public bool IsActive { get; set; } = true;
        public DateTime CreatedAt { get; set; }
    }

    public class JellyEmuSaveShareService
    {
        private readonly string _connectionString;
        private readonly ILogger<JellyEmuSaveShareService> _logger;
        private readonly object _dbLock = new();

        public JellyEmuSaveShareService(IApplicationPaths appPaths, ILogger<JellyEmuSaveShareService>? logger = null)
        {
            _logger = logger ?? NullLogger<JellyEmuSaveShareService>.Instance;
            var dbPath = Path.Combine(appPaths.DataPath, "jellyemu-shares.litedb");
            _connectionString = $"Filename={dbPath};Connection=shared";
            EnsureIndexes();
        }

        private void EnsureIndexes()
        {
            try
            {
                lock (_dbLock)
                {
                    using var db = new LiteDatabase(_connectionString);
                    var col = db.GetCollection<SaveShareRecord>("SaveShares");
                    col.EnsureIndex(x => x.UserId);
                    col.EnsureIndex(x => x.ItemId);
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "[JellyEmu] Failed to initialize SaveShares LiteDB indexes.");
            }
        }

        public SaveShareRecord? GetShareForSlot(string userId, string itemId, int slot)
        {
            lock (_dbLock)
            {
                using var db = new LiteDatabase(_connectionString);
                var col = db.GetCollection<SaveShareRecord>("SaveShares");
                return col.FindOne(x => x.UserId == userId && x.ItemId == itemId && x.Slot == slot && x.IsActive);
            }
        }

        public SaveShareRecord CreateOrGetShare(string userId, string itemId, int slot, string? gameName = null, string? platform = null)
        {
            lock (_dbLock)
            {
                using var db = new LiteDatabase(_connectionString);
                var col = db.GetCollection<SaveShareRecord>("SaveShares");
                var existing = col.FindOne(x => x.UserId == userId && x.ItemId == itemId && x.Slot == slot && x.IsActive);
                if (existing != null)
                {
                    return existing;
                }

                var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(16))
                    .Replace('+', '-')
                    .Replace('/', '_')
                    .TrimEnd('=');

                var record = new SaveShareRecord
                {
                    Id = token,
                    UserId = userId,
                    ItemId = itemId,
                    Slot = slot,
                    GameName = gameName ?? string.Empty,
                    Platform = platform ?? string.Empty,
                    IsActive = true,
                    CreatedAt = DateTime.UtcNow
                };

                col.Insert(record);
                return record;
            }
        }

        public bool RevokeShare(string userId, string itemId, int slot)
        {
            lock (_dbLock)
            {
                using var db = new LiteDatabase(_connectionString);
                var col = db.GetCollection<SaveShareRecord>("SaveShares");
                var deleted = col.DeleteMany(x => x.UserId == userId && x.ItemId == itemId && x.Slot == slot);
                return deleted > 0;
            }
        }

        public SaveShareRecord? GetActiveShareByToken(string token)
        {
            if (string.IsNullOrWhiteSpace(token)) return null;
            lock (_dbLock)
            {
                using var db = new LiteDatabase(_connectionString);
                var col = db.GetCollection<SaveShareRecord>("SaveShares");
                var rec = col.FindById(token);
                return rec != null && rec.IsActive ? rec : null;
            }
        }
    }
}
