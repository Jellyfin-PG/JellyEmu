using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Mime;
using JellyEmu.Services;
using LiteDB;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace JellyEmu.Controllers
{
    /// <summary>
    /// Stores and serves Jellyfin-instance-wide gameplay leaderboards submitted by RetroKit cores.
    /// Routes: /jellyemu/leaderboards/*
    /// </summary>
    [ApiController]
    [Authorize]
    public class JellyEmuLeaderboardController : JellyEmuBaseController
    {
        private static readonly object _dbLock = new();
        private readonly IUserManager _userManager;

        public JellyEmuLeaderboardController(
            ILibraryManager libraryManager,
            IApplicationPaths appPaths,
            ILogger<JellyEmuLeaderboardController> logger,
            JellyEmuEjsManager ejsManager,
            JellyEmuSessionService sessionService,
            IHttpClientFactory httpClientFactory,
            IUserManager userManager)
            : base(libraryManager, appPaths, logger, ejsManager, sessionService, httpClientFactory)
        {
            _userManager = userManager;
        }

        private string DbPath => Path.Combine(AppPaths.DataPath, "jellyemu-leaderboards.litedb");

        private sealed class LeaderboardScoreRecord
        {
            [BsonId]
            public string Id { get; set; } = string.Empty;
            public string ItemId { get; set; } = string.Empty;
            public long LeaderboardId { get; set; }
            public string UserId { get; set; } = string.Empty;
            public string Username { get; set; } = string.Empty;
            public string BoardTitle { get; set; } = string.Empty;
            public string Format { get; set; } = "VALUE";
            public bool LowerIsBetter { get; set; }
            public long Score { get; set; }
            public string FormattedScore { get; set; } = string.Empty;
            public string Core { get; set; } = string.Empty;
            public DateTime UpdatedAtUtc { get; set; }
        }

        public class SubmitLeaderboardScoreRequest
        {
            public long LeaderboardId { get; set; }
            public string? BoardTitle { get; set; }
            public string? Format { get; set; }
            public bool LowerIsBetter { get; set; }
            public long Score { get; set; }
            public string? Core { get; set; }
        }

        /// <summary>
        /// Submits a finished leaderboard score for a user on a game item.
        /// Keeps each user's best score per (itemId, leaderboardId).
        /// Path: POST /jellyemu/leaderboards/{itemId}/{userId}
        /// </summary>
        [HttpPost("/jellyemu/leaderboards/{itemId}/{userId}")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status403Forbidden)]
        public IActionResult SubmitScore(string itemId, string userId, [FromBody] SubmitLeaderboardScoreRequest request)
        {
            if (!IsValidId(itemId) || !IsValidId(userId))
                return BadRequest("Invalid item or user ID.");

            if (!VerifyUser(userId))
                return Forbid();

            if (request == null || request.LeaderboardId <= 0)
                return BadRequest("A valid leaderboardId is required.");

            var normalizedItemId = itemId.Replace("-", string.Empty).ToLowerInvariant();
            var normalizedUserId = userId.Replace("-", string.Empty).ToLowerInvariant();
            var username = ResolveUsername(normalizedUserId);
            var title = string.IsNullOrWhiteSpace(request.BoardTitle)
                ? $"Leaderboard {request.LeaderboardId}"
                : request.BoardTitle.Trim();
            if (title.Length > 160) title = title[..160];

            var format = string.IsNullOrWhiteSpace(request.Format)
                ? "VALUE"
                : request.Format.Trim().ToUpperInvariant();
            var formatted = FormatScore(request.Score, format);
            var core = (request.Core ?? string.Empty).Trim();
            if (core.Length > 64) core = core[..64];

            var recordId = $"{normalizedItemId}:{request.LeaderboardId}:{normalizedUserId}";
            bool isNewBest = false;
            long bestScore = request.Score;
            int rank = 1;
            int totalEntries = 1;

            lock (_dbLock)
            {
                Directory.CreateDirectory(AppPaths.DataPath);
                using var db = new LiteDatabase(DbPath);
                var col = db.GetCollection<LeaderboardScoreRecord>("scores");
                col.EnsureIndex(x => x.ItemId);
                col.EnsureIndex(x => x.LeaderboardId);

                var existing = col.FindById(recordId);
                if (existing == null)
                {
                    isNewBest = true;
                    col.Upsert(new LeaderboardScoreRecord
                    {
                        Id = recordId,
                        ItemId = normalizedItemId,
                        LeaderboardId = request.LeaderboardId,
                        UserId = normalizedUserId,
                        Username = username,
                        BoardTitle = title,
                        Format = format,
                        LowerIsBetter = request.LowerIsBetter,
                        Score = request.Score,
                        FormattedScore = formatted,
                        Core = core,
                        UpdatedAtUtc = DateTime.UtcNow
                    });
                }
                else
                {
                    var better = request.LowerIsBetter
                        ? request.Score < existing.Score
                        : request.Score > existing.Score;

                    existing.Username = username;
                    existing.BoardTitle = title;
                    existing.Format = format;
                    existing.LowerIsBetter = request.LowerIsBetter;

                    if (better)
                    {
                        isNewBest = true;
                        existing.Score = request.Score;
                        existing.FormattedScore = formatted;
                        existing.Core = core;
                        existing.UpdatedAtUtc = DateTime.UtcNow;
                    }

                    col.Upsert(existing);
                    bestScore = existing.Score;
                }

                var boardScores = col.Find(x => x.ItemId == normalizedItemId && x.LeaderboardId == request.LeaderboardId).ToList();
                var ordered = request.LowerIsBetter
                    ? boardScores.OrderBy(x => x.Score).ThenBy(x => x.UpdatedAtUtc).ToList()
                    : boardScores.OrderByDescending(x => x.Score).ThenBy(x => x.UpdatedAtUtc).ToList();

                totalEntries = ordered.Count;
                var idx = ordered.FindIndex(x => x.UserId == normalizedUserId);
                rank = idx >= 0 ? idx + 1 : totalEntries;
            }

            return Ok(new
            {
                accepted = true,
                isNewBest,
                leaderboardId = request.LeaderboardId,
                boardTitle = title,
                score = bestScore,
                formattedScore = FormatScore(bestScore, format),
                rank,
                totalEntries
            });
        }

        /// <summary>
        /// Returns all Jellyfin-instance-wide leaderboards and ranked user scores for a game item.
        /// Path: GET /jellyemu/leaderboards/{itemId}
        /// </summary>
        [HttpGet("/jellyemu/leaderboards/{itemId}")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public IActionResult GetGameLeaderboards(string itemId)
        {
            if (!IsValidId(itemId))
                return BadRequest("Invalid item ID.");

            var normalizedItemId = itemId.Replace("-", string.Empty).ToLowerInvariant();
            List<LeaderboardScoreRecord> records;

            lock (_dbLock)
            {
                if (!System.IO.File.Exists(DbPath))
                {
                    return Ok(new { itemId = normalizedItemId, leaderboards = Array.Empty<object>() });
                }

                using var db = new LiteDatabase(DbPath);
                var col = db.GetCollection<LeaderboardScoreRecord>("scores");
                records = col.Find(x => x.ItemId == normalizedItemId).ToList();
            }

            var boards = records
                .GroupBy(x => x.LeaderboardId)
                .OrderBy(g => g.Key)
                .Select(g =>
                {
                    var sample = g.First();
                    var ordered = sample.LowerIsBetter
                        ? g.OrderBy(x => x.Score).ThenBy(x => x.UpdatedAtUtc).ToList()
                        : g.OrderByDescending(x => x.Score).ThenBy(x => x.UpdatedAtUtc).ToList();

                    var entries = ordered.Select((entry, index) => new
                    {
                        rank = index + 1,
                        userId = entry.UserId,
                        username = string.IsNullOrWhiteSpace(entry.Username) ? ResolveUsername(entry.UserId) : entry.Username,
                        score = entry.Score,
                        formattedScore = string.IsNullOrWhiteSpace(entry.FormattedScore)
                            ? FormatScore(entry.Score, entry.Format)
                            : entry.FormattedScore,
                        core = entry.Core,
                        updatedAt = entry.UpdatedAtUtc
                    }).ToList();

                    return new
                    {
                        leaderboardId = g.Key,
                        title = sample.BoardTitle,
                        format = sample.Format,
                        lowerIsBetter = sample.LowerIsBetter,
                        entries
                    };
                })
                .ToList();

            return Ok(new { itemId = normalizedItemId, leaderboards = boards });
        }

        private string ResolveUsername(string normalizedUserId)
        {
            try
            {
                if (Guid.TryParse(normalizedUserId, out var guid))
                {
                    var user = _userManager.GetUserById(guid);
                    if (user != null && !string.IsNullOrWhiteSpace(user.Username))
                    {
                        return user.Username;
                    }
                }
            }
            catch { }

            return normalizedUserId.Length > 8 ? $"Player {normalizedUserId[..8]}" : normalizedUserId;
        }

        internal static string FormatScore(long score, string format)
        {
            var fmt = (format ?? "VALUE").Trim().ToUpperInvariant();
            if (fmt is "TIME" or "FRAMES")
            {
                // RetroAchievements TIME/FRAMES values are typically frame counts (60 fps)
                var totalCentis = (long)Math.Round(Math.Abs(score) * 100.0 / 60.0);
                var mins = totalCentis / 6000;
                var secs = (totalCentis % 6000) / 100;
                var cs = totalCentis % 100;
                var prefix = score < 0 ? "-" : string.Empty;
                return $"{prefix}{mins}:{secs:D2}.{cs:D2}";
            }
            if (fmt is "MILLISECS" or "MILLISECONDS")
            {
                var totalCentis = Math.Abs(score) / 10;
                var mins = totalCentis / 6000;
                var secs = (totalCentis % 6000) / 100;
                var cs = totalCentis % 100;
                var prefix = score < 0 ? "-" : string.Empty;
                return $"{prefix}{mins}:{secs:D2}.{cs:D2}";
            }
            if (fmt is "SECS")
            {
                var abs = Math.Abs(score);
                var mins = abs / 60;
                var secs = abs % 60;
                var prefix = score < 0 ? "-" : string.Empty;
                return $"{prefix}{mins}:{secs:D2}";
            }
            if (fmt is "SCORE" or "POINTS")
            {
                return $"{score.ToString("N0", CultureInfo.InvariantCulture)} pts";
            }
            return score.ToString("N0", CultureInfo.InvariantCulture);
        }
    }
}
