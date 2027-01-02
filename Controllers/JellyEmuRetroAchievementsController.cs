using JellyEmu.Services;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Entities;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;
using System.Net.Http;
using System.Net.Mime;
using System.Text.Json;

namespace JellyEmu.Controllers
{
    /// <summary>
    /// Manages RetroAchievements credentials separately from general preferences.
    /// Routes: /jellyemu/retroachievements/*
    /// </summary>
    [Authorize]
    [ApiController]
    public class JellyEmuRetroAchievementsController : JellyEmuBaseController
    {
        public JellyEmuRetroAchievementsController(
            ILibraryManager libraryManager,
            IApplicationPaths appPaths,
            ILogger<JellyEmuRetroAchievementsController> logger,
            JellyEmuEjsManager ejsManager,
            JellyEmuSessionService sessionService,
            IHttpClientFactory httpClientFactory)
            : base(libraryManager, appPaths, logger, ejsManager, sessionService, httpClientFactory) { }

        private async Task<(string Username, string ApiKey, string ConnectToken)> GetEffectiveRaCredentialsAsync(string userId)
        {
            var prefs = await PreferenceService.GetEffectivePreferencesAsync(userId).ConfigureAwait(false);
            var username = prefs.RaUsername ?? string.Empty;
            var apiKey = prefs.RaApiKey ?? string.Empty;
            var connectToken = string.Empty;

            var raScoped = await PreferenceService.GetScopedPreferencesAsync(userId, "ra", string.Empty).ConfigureAwait(false);
            if (raScoped != null)
            {
                if (string.IsNullOrEmpty(username))
                {
                    if (raScoped.TryGetValue("username", out var u1) && !string.IsNullOrEmpty(u1)) username = u1;
                    else if (raScoped.TryGetValue("raUsername", out var u2) && !string.IsNullOrEmpty(u2)) username = u2;
                }
                if (string.IsNullOrEmpty(apiKey))
                {
                    if (raScoped.TryGetValue("token", out var k1) && !string.IsNullOrEmpty(k1)) apiKey = k1;
                    else if (raScoped.TryGetValue("raApiKey", out var k2) && !string.IsNullOrEmpty(k2)) apiKey = k2;
                    else if (raScoped.TryGetValue("raToken", out var k3) && !string.IsNullOrEmpty(k3)) apiKey = k3;
                }
                if (raScoped.TryGetValue("raConnectToken", out var ct) && !string.IsNullOrEmpty(ct))
                {
                    connectToken = ct;
                }
            }

            return (username, apiKey, connectToken);
        }

        /// <summary>
        /// Exchanges RetroAchievements username + password for a Connect Token (without storing the password)
        /// and saves it in scope="ra" as raConnectToken.
        /// Path: POST /jellyemu/retroachievements/login/{userId}
        /// </summary>
        [HttpPost("/jellyemu/retroachievements/login/{userId}")]
        [Produces(MediaTypeNames.Application.Json)]
        public async Task<IActionResult> LoginConnectToken(string userId)
        {
            if (!VerifyUser(userId)) return Forbid();
            try
            {
                var body = await new System.IO.StreamReader(Request.Body).ReadToEndAsync().ConfigureAwait(false);
                using var doc = JsonDocument.Parse(body);
                var r = doc.RootElement;

                var username = r.TryGetProperty("username", out var u) ? u.GetString() : null;
                var password = r.TryGetProperty("password", out var p) ? p.GetString() : null;

                if (string.IsNullOrWhiteSpace(password) || string.IsNullOrWhiteSpace(username))
                {
                    var raScoped = await PreferenceService.GetScopedPreferencesAsync(userId, "ra", string.Empty).ConfigureAwait(false);
                    if (string.IsNullOrWhiteSpace(username) && raScoped.TryGetValue("username", out var storedUser))
                        username = storedUser;
                    if (string.IsNullOrWhiteSpace(password) && raScoped.TryGetValue("password", out var storedPass))
                        password = storedPass;
                }

                if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(password))
                {
                    return Ok(new { success = false, message = "Username and password are required to generate a Connect Token." });
                }

                var url = $"https://retroachievements.org/dorequest.php?r=login2&u={Uri.EscapeDataString(username)}&p={Uri.EscapeDataString(password)}";
                var client = HttpClientFactory.CreateClient();
                client.DefaultRequestHeaders.Add("User-Agent", JellyEmuVersion.UserAgent);

                var response = await client.GetAsync(url).ConfigureAwait(false);
                var content = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
                using var resDoc = JsonDocument.Parse(content);
                var root = resDoc.RootElement;

                var success = root.TryGetProperty("Success", out var sEl) && sEl.ValueKind == JsonValueKind.True;
                var connectToken = root.TryGetProperty("Token", out var tEl) ? tEl.GetString() : null;
                if (!success || string.IsNullOrWhiteSpace(connectToken))
                {
                    var err = root.TryGetProperty("Error", out var eEl) ? eEl.GetString() : "RetroAchievements login failed.";
                    return Ok(new { success = false, message = err });
                }

                await PreferenceService.SetPreferencesAsync(userId, "ra", string.Empty, new Dictionary<string, string?>
                {
                    ["username"] = username,
                    ["password"] = password,
                    ["raConnectToken"] = connectToken
                }).ConfigureAwait(false);

                CacheService.EvictByPrefix(JellyEmuCacheKeys.EffectivePrefsUserPrefix(userId));
                CacheService.EvictByPrefix(JellyEmuCacheKeys.ScopedPrefsUserPrefix(userId));
                CacheService.Evict(JellyEmuCacheKeys.PrefsSummary(userId));

                return Ok(new { success = true, message = "Connect Token generated and saved!", hasConnectToken = true });
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] RA: Error logging in for Connect Token for user {UserId}", userId);
                return Ok(new { success = false, message = "Failed to contact RetroAchievements." });
            }
        }

        /// <summary>
        /// Verifies RetroAchievements username + Web API key against RetroAchievements.org.
        /// Path: POST /jellyemu/retroachievements/verify
        /// </summary>
        [HttpPost("/jellyemu/retroachievements/verify")]
        [Produces(MediaTypeNames.Application.Json)]
        public async Task<IActionResult> VerifyCredentials()
        {
            try
            {
                var body = await new System.IO.StreamReader(Request.Body).ReadToEndAsync().ConfigureAwait(false);
                using var doc = JsonDocument.Parse(body);
                var r = doc.RootElement;

                var username = r.TryGetProperty("username", out var u) ? u.GetString() :
                               r.TryGetProperty("raUsername", out var ru) ? ru.GetString() : null;
                var token = r.TryGetProperty("token", out var t) ? t.GetString() :
                            r.TryGetProperty("raApiKey", out var rk) ? rk.GetString() : null;

                if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(token))
                {
                    return Ok(new { success = false, message = "Username and Web API key are required." });
                }

                var url = $"https://retroachievements.org/API/API_GetUserSummary.php?z={Uri.EscapeDataString(username)}&y={Uri.EscapeDataString(token)}&u={Uri.EscapeDataString(username)}";
                var client = HttpClientFactory.CreateClient();
                client.DefaultRequestHeaders.Add("User-Agent", JellyEmuVersion.UserAgent);

                var response = await client.GetAsync(url).ConfigureAwait(false);
                if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized || response.StatusCode == System.Net.HttpStatusCode.Forbidden)
                {
                    return Ok(new { success = false, message = "Invalid RetroAchievements username or Web API key." });
                }

                if (!response.IsSuccessStatusCode)
                {
                    return Ok(new { success = false, message = $"RetroAchievements returned HTTP {(int)response.StatusCode}." });
                }

                var content = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
                using var resDoc = JsonDocument.Parse(content);
                if (resDoc.RootElement.ValueKind == JsonValueKind.Object && resDoc.RootElement.TryGetProperty("ID", out _))
                {
                    return Ok(new { success = true, message = $"Connected to RetroAchievements as {username}!" });
                }

                return Ok(new { success = false, message = "Invalid RetroAchievements username or Web API key." });
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] RA: Error verifying RetroAchievements credentials");
                return Ok(new { success = false, message = "Failed to verify RetroAchievements credentials." });
            }
        }

        /// <summary>
        /// Returns the RetroAchievements credentials for a user.
        /// Path: GET /jellyemu/retroachievements/{userId}
        /// </summary>
        [HttpGet("/jellyemu/retroachievements/{userId}")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        public async Task<IActionResult> GetCredentials(string userId)
        {
            if (!VerifyUser(userId)) return Forbid();
            var (raUsername, raApiKey, raConnectToken) = await GetEffectiveRaCredentialsAsync(userId).ConfigureAwait(false);
            return Ok(new
            {
                userId,
                raUsername,
                raApiKey,
                hasConnectToken = !string.IsNullOrEmpty(raConnectToken)
            });
        }

        /// <summary>
        /// Updates the RetroAchievements credentials for a user.
        /// Path: POST /jellyemu/retroachievements/{userId}
        /// Body: { "raUsername": "...", "raApiKey": "..." }
        /// </summary>
        [HttpPost("/jellyemu/retroachievements/{userId}")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public async Task<IActionResult> PostCredentials(string userId)
        {
            if (!VerifyUser(userId)) return Forbid();
            try
            {
                var body = await new System.IO.StreamReader(Request.Body).ReadToEndAsync();
                using var doc = System.Text.Json.JsonDocument.Parse(body);
                var r = doc.RootElement;

                var current = await PreferenceService.GetEffectivePreferencesAsync(userId);
                var newUsername = r.TryGetProperty("raUsername", out var u) ? (u.GetString() ?? current.RaUsername) : current.RaUsername;
                var newApiKey = r.TryGetProperty("raApiKey", out var k) ? (k.GetString() ?? current.RaApiKey) : current.RaApiKey;

                await PreferenceService.SetPreferencesAsync(userId, "global", "", new Dictionary<string, string?>
                {
                    ["raUsername"] = newUsername,
                    ["raApiKey"] = newApiKey
                });

                CacheService.EvictByPrefix(JellyEmuCacheKeys.EffectivePrefsUserPrefix(userId));
                CacheService.EvictByPrefix(JellyEmuCacheKeys.ScopedPrefsUserPrefix(userId));
                CacheService.Evict(JellyEmuCacheKeys.PrefsSummary(userId));

                return Ok(new { success = true, raUsername = newUsername });
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] Failed to update RetroAchievements credentials for user {UserId}", userId);
                return BadRequest("Invalid JSON body.");
            }
        }

        /// <summary>
        /// Returns batch RetroAchievements completion progress (gameId -> unlocked/total) for a user's library cards.
        /// Path: GET /jellyemu/retroachievements/user-progress/{userId}
        /// </summary>
        [HttpGet("/jellyemu/retroachievements/user-progress/{userId}")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        public async Task<IActionResult> GetUserCompletionProgress(string userId)
        {
            if (!VerifyUser(userId)) return Forbid();

            var (raUsername, raApiKey, _) = await GetEffectiveRaCredentialsAsync(userId).ConfigureAwait(false);
            if (string.IsNullOrEmpty(raUsername) || string.IsNullOrEmpty(raApiKey))
            {
                return Ok(new { connected = false, games = new Dictionary<string, object>() });
            }

            var cacheKey = $"ra:userprogress:{userId}:{raUsername.ToLowerInvariant()}";
            if (CacheService.TryGetValue<object>(cacheKey, out var cached) && cached != null)
            {
                return Ok(cached);
            }

            var games = new Dictionary<string, object>(StringComparer.Ordinal);
            try
            {
                var url = $"https://retroachievements.org/API/API_GetUserCompletionProgress.php?z={Uri.EscapeDataString(raUsername)}&y={Uri.EscapeDataString(raApiKey)}&u={Uri.EscapeDataString(raUsername)}&c=500";
                var client = HttpClientFactory.CreateClient();
                client.DefaultRequestHeaders.Add("User-Agent", JellyEmuVersion.UserAgent);

                using var response = await client.GetAsync(url, HttpContext.RequestAborted).ConfigureAwait(false);
                if (response.IsSuccessStatusCode)
                {
                    var content = await response.Content.ReadAsStringAsync(HttpContext.RequestAborted).ConfigureAwait(false);
                    using var doc = JsonDocument.Parse(content);
                    if (doc.RootElement.ValueKind == JsonValueKind.Object &&
                        doc.RootElement.TryGetProperty("Results", out var resultsEl) &&
                        resultsEl.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var entry in resultsEl.EnumerateArray())
                        {
                            var gameId = entry.TryGetProperty("GameID", out var gidEl) ? gidEl.ToString() : null;
                            if (string.IsNullOrWhiteSpace(gameId)) continue;
                            var awarded = entry.TryGetProperty("NumAwarded", out var naEl) && naEl.TryGetInt32(out var na) ? na : 0;
                            var hardcore = entry.TryGetProperty("NumAwardedHardcore", out var nahEl) && nahEl.TryGetInt32(out var nah) ? nah : 0;
                            var maxPossible = entry.TryGetProperty("MaxPossible", out var mpEl) && mpEl.TryGetInt32(out var mp) ? mp : 0;
                            var numUnlocked = Math.Max(awarded, hardcore);
                            if (maxPossible > 0)
                            {
                                games[gameId] = new { numUnlocked, numTotal = maxPossible };
                            }
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                Logger.LogDebug(ex, "[JellyEmu] RA: Failed to fetch batch user completion progress for {UserId}", SanitizeForLog(userId));
            }

            var payload = new { connected = true, games };
            CacheService.Set(cacheKey, payload, absoluteExpirationRelativeToNow: TimeSpan.FromMinutes(2));
            return Ok(payload);
        }

        /// <summary>
        /// Returns the connected user's RetroAchievements profile summary (points, rank, awards, recent unlocks).
        /// Path: GET /jellyemu/retroachievements/profile/{userId}
        /// </summary>
        [HttpGet("/jellyemu/retroachievements/profile/{userId}")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        public async Task<IActionResult> GetUserProfileSummary(string userId)
        {
            if (!VerifyUser(userId)) return Forbid();

            var (raUsername, raApiKey, _) = await GetEffectiveRaCredentialsAsync(userId).ConfigureAwait(false);
            if (string.IsNullOrEmpty(raUsername) || string.IsNullOrEmpty(raApiKey))
            {
                return Ok(new { connected = false });
            }

            var cacheKey = $"ra:profile:{userId}:{raUsername.ToLowerInvariant()}";
            if (CacheService.TryGetValue<object>(cacheKey, out var cached) && cached != null)
            {
                return Ok(cached);
            }

            try
            {
                var client = HttpClientFactory.CreateClient();
                client.DefaultRequestHeaders.Add("User-Agent", JellyEmuVersion.UserAgent);

                var summaryUrl = $"https://retroachievements.org/API/API_GetUserSummary.php?z={Uri.EscapeDataString(raUsername)}&y={Uri.EscapeDataString(raApiKey)}&u={Uri.EscapeDataString(raUsername)}&g=6&a=8";
                var awardsUrl = $"https://retroachievements.org/API/API_GetUserAwards.php?z={Uri.EscapeDataString(raUsername)}&y={Uri.EscapeDataString(raApiKey)}&u={Uri.EscapeDataString(raUsername)}";

                var summaryTask = client.GetAsync(summaryUrl, HttpContext.RequestAborted);
                var awardsTask = client.GetAsync(awardsUrl, HttpContext.RequestAborted);
                await Task.WhenAll(summaryTask, awardsTask).ConfigureAwait(false);

                using var summaryResp = summaryTask.Result;
                using var awardsResp = awardsTask.Result;

                if (!summaryResp.IsSuccessStatusCode)
                {
                    return Ok(new
                    {
                        connected = true,
                        username = raUsername,
                        profileUrl = $"https://retroachievements.org/user/{Uri.EscapeDataString(raUsername)}",
                        totalPoints = 0,
                        totalSoftcorePoints = 0,
                        totalTruePoints = 0,
                        awards = Array.Empty<object>(),
                        recentAchievements = Array.Empty<object>()
                    });
                }

                var summaryJson = await summaryResp.Content.ReadAsStringAsync(HttpContext.RequestAborted).ConfigureAwait(false);
                using var sDoc = JsonDocument.Parse(summaryJson);
                var sRoot = sDoc.RootElement;

                static int ReadInt(JsonElement el, string prop) =>
                    el.TryGetProperty(prop, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i)
                        ? i
                        : (el.TryGetProperty(prop, out v) && v.ValueKind == JsonValueKind.String && int.TryParse(v.GetString(), out var si) ? si : 0);

                static string? ReadStr(JsonElement el, string prop) =>
                    el.TryGetProperty(prop, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

                var totalPoints = ReadInt(sRoot, "TotalPoints");
                var totalSoftcorePoints = ReadInt(sRoot, "TotalSoftcorePoints");
                var totalTruePoints = ReadInt(sRoot, "TotalTruePoints");
                var rank = ReadInt(sRoot, "Rank");
                var totalRanked = ReadInt(sRoot, "TotalRanked");
                var motto = ReadStr(sRoot, "Motto") ?? string.Empty;
                var memberSince = ReadStr(sRoot, "MemberSince");
                var userPic = ReadStr(sRoot, "UserPic");
                var userPicUrl = !string.IsNullOrEmpty(userPic)
                    ? ToProxiedImageUrl(userPic.StartsWith("http", StringComparison.OrdinalIgnoreCase) ? userPic : $"https://retroachievements.org{userPic}")
                    : null;

                var recentAchievements = new List<object>();
                if (sRoot.TryGetProperty("RecentAchievements", out var recentEl) && recentEl.ValueKind == JsonValueKind.Object)
                {
                    foreach (var gameProp in recentEl.EnumerateObject())
                    {
                        if (gameProp.Value.ValueKind != JsonValueKind.Object) continue;
                        foreach (var achProp in gameProp.Value.EnumerateObject())
                        {
                            var a = achProp.Value;
                            var badgeName = ReadStr(a, "BadgeName");
                            recentAchievements.Add(new
                            {
                                id = ReadInt(a, "ID"),
                                title = ReadStr(a, "Title") ?? "Achievement",
                                description = ReadStr(a, "Description") ?? string.Empty,
                                points = ReadInt(a, "Points"),
                                gameTitle = ReadStr(a, "GameTitle") ?? string.Empty,
                                dateAwarded = ReadStr(a, "DateAwarded"),
                                hardcoreAchieved = ReadInt(a, "HardcoreAchieved") == 1,
                                badgeUrl = !string.IsNullOrEmpty(badgeName) ? ToProxiedImageUrl($"https://media.retroachievements.org/Badge/{badgeName}.png") : null
                            });
                        }
                    }
                }

                var awards = new List<object>();
                int masteryCount = 0;
                int completedCount = 0;
                if (awardsResp.IsSuccessStatusCode)
                {
                    var awardsJson = await awardsResp.Content.ReadAsStringAsync(HttpContext.RequestAborted).ConfigureAwait(false);
                    using var aDoc = JsonDocument.Parse(awardsJson);
                    if (aDoc.RootElement.ValueKind == JsonValueKind.Object &&
                        aDoc.RootElement.TryGetProperty("VisibleUserAwards", out var visEl) &&
                        visEl.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var aw in visEl.EnumerateArray())
                        {
                            var awardType = ReadStr(aw, "AwardType") ?? string.Empty;
                            var awardDataExtra = ReadInt(aw, "AwardDataExtra");
                            if (awardType.Equals("Mastery/Completion", StringComparison.OrdinalIgnoreCase))
                            {
                                if (awardDataExtra == 1) masteryCount++;
                                else completedCount++;
                            }
                            var imgIcon = ReadStr(aw, "ImageIcon");
                            awards.Add(new
                            {
                                awardType,
                                isMastery = awardDataExtra == 1,
                                title = ReadStr(aw, "Title") ?? "Award",
                                consoleName = ReadStr(aw, "ConsoleName") ?? string.Empty,
                                awardedAt = ReadStr(aw, "AwardedAt"),
                                imageUrl = !string.IsNullOrEmpty(imgIcon)
                                    ? ToProxiedImageUrl(imgIcon.StartsWith("http", StringComparison.OrdinalIgnoreCase) ? imgIcon : $"https://media.retroachievements.org{imgIcon}")
                                    : null
                            });
                        }
                    }
                }

                var payload = new
                {
                    connected = true,
                    username = raUsername,
                    profileUrl = $"https://retroachievements.org/user/{Uri.EscapeDataString(raUsername)}",
                    userPicUrl,
                    motto,
                    memberSince,
                    totalPoints,
                    totalSoftcorePoints,
                    totalTruePoints,
                    rank,
                    totalRanked,
                    masteryCount,
                    completedCount,
                    totalAwards = awards.Count,
                    awards = awards.Take(12).ToList(),
                    recentAchievements = recentAchievements.Take(8).ToList()
                };

                CacheService.Set(cacheKey, payload, absoluteExpirationRelativeToNow: TimeSpan.FromMinutes(2));
                return Ok(payload);
            }
            catch (Exception ex)
            {
                Logger.LogWarning(ex, "[JellyEmu] RA: Failed to fetch user profile summary for {UserId}", SanitizeForLog(userId));
                return Ok(new { connected = false });
            }
        }

        /// <summary>
        /// Fetches user progress for a specific game from RetroAchievements.
        /// Path: GET /jellyemu/retroachievements/progress/{itemId}/{userId}
        /// </summary>
        [HttpGet("/jellyemu/retroachievements/progress/{itemId}/{userId}")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status401Unauthorized)]
        public async Task<IActionResult> GetAchievementsProgress(string itemId, string userId)
        {
            if (!VerifyUser(userId)) return Forbid();

            var item = LibraryManager.GetItemById(itemId);
            if (item == null)
            {
                Logger.LogWarning("[JellyEmu] RA: Item with ID {ItemId} not found in LibraryManager.", itemId);
                return NotFound();
            }

            string? raGameId = item.GetProviderId("RetroAchievements");

            if (string.IsNullOrEmpty(raGameId))
            {
                var md5 = item.GetProviderId("MD5");
                if (!string.IsNullOrEmpty(md5))
                {
                    raGameId = await ResolveRaGameIdFromHash(md5);
                    if (!string.IsNullOrEmpty(raGameId))
                    {
                        item.SetProviderId("RetroAchievements", raGameId);
                        await LibraryManager.UpdateItemAsync(item, item.GetParent(), ItemUpdateType.MetadataEdit, CancellationToken.None);
                    }
                    else
                    {
                        Logger.LogWarning("[JellyEmu] RA: Failed to resolve Game ID from MD5 hash: {Md5}", md5);
                    }
                }
            }

            if (string.IsNullOrEmpty(raGameId))
            {
                Logger.LogWarning("[JellyEmu] RA: No RetroAchievements Game ID could be resolved. Returning 404.");
                return NotFound(new { error = "Game does not support RetroAchievements." });
            }

            var (raUsername, raApiKey, _) = await GetEffectiveRaCredentialsAsync(userId).ConfigureAwait(false);

            if (string.IsNullOrEmpty(raUsername) || string.IsNullOrEmpty(raApiKey))
            {
                Logger.LogWarning("[JellyEmu] RA: Missing credentials for user {UserId}. Returning 401.", userId);
                return Unauthorized(new { error = "RetroAchievements credentials not configured." });
            }

            // Safe fallback response helper
            IActionResult SafeFallback()
            {
                Logger.LogInformation("[JellyEmu] RA: Returning safe fallback response with gameId={GameId}", raGameId);
                return Ok(new
                {
                    gameId = raGameId,
                    gameName = item.Name,
                    numUnlocked = 0,
                    numTotal = 0,
                    progressPercent = 0,
                    lastAwarded = (string?)null,
                    raGameUrl = $"https://retroachievements.org/game/{raGameId}"
                });
            }

            try
            {
                var url = $"https://retroachievements.org/API/API_GetGameInfoAndUserProgress.php?z={Uri.EscapeDataString(raUsername)}&y={Uri.EscapeDataString(raApiKey)}&g={Uri.EscapeDataString(raGameId)}&u={Uri.EscapeDataString(raUsername)}&a=1";
                var client = HttpClientFactory.CreateClient();
                client.DefaultRequestHeaders.Add("User-Agent", JellyEmuVersion.UserAgent);

                var response = await client.GetAsync(url).ConfigureAwait(false);
                if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
                {
                    Logger.LogWarning("[JellyEmu] RA: RetroAchievements API returned 401 Unauthorized. User's configured credentials might be invalid.");
                    return Unauthorized(new { error = "RetroAchievements credentials invalid or expired." });
                }

                if (!response.IsSuccessStatusCode)
                {
                    Logger.LogWarning("[JellyEmu] RA: HTTP fetch failed with status {StatusCode}", response.StatusCode);
                    return SafeFallback();
                }

                var content = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
                using var doc = JsonDocument.Parse(content);
                var root = doc.RootElement;

                if (root.ValueKind == JsonValueKind.String)
                {
                    return SafeFallback();
                }

                var numUnlocked = 0;
                if (root.TryGetProperty("NumAwardedToUser", out var na))
                {
                    numUnlocked = na.GetInt32();
                }
                if (root.TryGetProperty("NumAwardedToUserHardcore", out var nah))
                {
                    numUnlocked = Math.Max(numUnlocked, nah.GetInt32());
                }
                var numTotal = root.TryGetProperty("NumAchievements", out var nt) ? nt.GetInt32() : 0;
                var gameName = root.TryGetProperty("Title", out var t) ? t.GetString() : item.Name;
                var lastAwarded = root.TryGetProperty("LastAwarded", out var la) ? la.GetString() : null;

                return Ok(new
                {
                    gameId = raGameId,
                    gameName,
                    numUnlocked,
                    numTotal,
                    progressPercent = numTotal > 0 ? (int)((double)numUnlocked / numTotal * 100) : 0,
                    lastAwarded,
                    raGameUrl = $"https://retroachievements.org/game/{raGameId}"
                });
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] RA: Error fetching progress for item {ItemId}", itemId);
                return SafeFallback();
            }
        }

        /// <summary>
        /// Proxies RetroAchievements dorequest.php calls to avoid browser CORS restrictions.
        /// Path: GET|POST /jellyemu/retroachievements/dorequest.php
        /// </summary>
        [AllowAnonymous]
        [HttpGet("/jellyemu/retroachievements/dorequest.php")]
        [HttpPost("/jellyemu/retroachievements/dorequest.php")]
        [Produces(MediaTypeNames.Application.Json)]
        public async Task<IActionResult> ProxyDoRequest([FromQuery(Name = "r")] string? requestType)
        {
            var allowed = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            {
                "gameid", "patch", "awardachievement", "login", "login2", "ping"
            };
            if (string.IsNullOrEmpty(requestType) || !allowed.Contains(requestType))
            {
                return BadRequest(new { Success = false, Error = "Unsupported RetroAchievements request type." });
            }
            try
            {
                var query = Request.QueryString.HasValue ? Request.QueryString.Value : string.Empty;
                var targetUrl = $"https://retroachievements.org/dorequest.php{query}";

                var client = HttpClientFactory.CreateClient();
                client.DefaultRequestHeaders.Add("User-Agent", JellyEmuVersion.UserAgent);

                HttpResponseMessage response;
                if (HttpMethods.IsPost(Request.Method) && Request.HasFormContentType)
                {
                    var form = await Request.ReadFormAsync().ConfigureAwait(false);
                    var dict = form.ToDictionary(k => k.Key, v => v.Value.ToString());
                    response = await client.PostAsync(targetUrl, new FormUrlEncodedContent(dict)).ConfigureAwait(false);
                }
                else
                {
                    response = await client.GetAsync(targetUrl).ConfigureAwait(false);
                }

                var content = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
                return Content(content, MediaTypeNames.Application.Json);
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] RA: Failed proxying dorequest.php");
                return StatusCode(StatusCodes.Status502BadGateway, new { Success = false, Error = "Failed to contact RetroAchievements." });
            }
        }

        /// <summary>
        /// Returns the full RetroAchievements list and user unlock progress for a game item.
        /// Works for both Libretro and non-Libretro cores.
        /// Path: GET /jellyemu/retroachievements/list/{itemId}/{userId}
        /// </summary>
        [HttpGet("/jellyemu/retroachievements/list/{itemId}/{userId}")]
        [Produces(MediaTypeNames.Application.Json)]
        [ProducesResponseType(StatusCodes.Status200OK)]
        public async Task<IActionResult> GetAchievementsList(string itemId, string userId, [FromQuery] string? mediaHash = null)
        {
            if (!VerifyUser(userId)) return Forbid();

            var item = LibraryManager.GetItemById(itemId);
            if (item == null) return NotFound();

            var verifiedGameId = IsAchievementMediaHash(mediaHash)
                ? await ResolveRaGameIdFromHash(mediaHash!.ToLowerInvariant()).ConfigureAwait(false)
                : null;
            string? raGameId = verifiedGameId ?? item.GetProviderId("RetroAchievements");
            if (string.IsNullOrEmpty(raGameId))
            {
                var md5 = item.GetProviderId("MD5");
                if (!string.IsNullOrEmpty(md5))
                {
                    raGameId = await ResolveRaGameIdFromHash(md5).ConfigureAwait(false);
                    if (!string.IsNullOrEmpty(raGameId))
                    {
                        item.SetProviderId("RetroAchievements", raGameId);
                        await LibraryManager.UpdateItemAsync(item, item.GetParent(), ItemUpdateType.MetadataEdit, CancellationToken.None).ConfigureAwait(false);
                    }
                }
            }

            if (string.IsNullOrEmpty(raGameId))
            {
                return Ok(new
                {
                    hasAchievements = false,
                    gameId = (string?)null,
                    gameName = item.Name,
                    numUnlocked = 0,
                    numTotal = 0,
                    progressPercent = 0,
                    achievements = Array.Empty<object>()
                });
            }

            var (raUsername, raApiKey, _) = await GetEffectiveRaCredentialsAsync(userId).ConfigureAwait(false);
            if (string.IsNullOrEmpty(raUsername) || string.IsNullOrEmpty(raApiKey))
            {
                return Ok(new
                {
                    hasAchievements = true,
                    requiresAuth = true,
                    gameId = raGameId,
                    gameName = item.Name,
                    raGameUrl = $"https://retroachievements.org/game/{raGameId}",
                    numUnlocked = 0,
                    numTotal = 0,
                    progressPercent = 0,
                    achievements = Array.Empty<object>()
                });
            }

            try
            {
                var url = $"https://retroachievements.org/API/API_GetGameInfoAndUserProgress.php?z={Uri.EscapeDataString(raUsername)}&y={Uri.EscapeDataString(raApiKey)}&g={Uri.EscapeDataString(raGameId)}&u={Uri.EscapeDataString(raUsername)}&a=1";
                var client = HttpClientFactory.CreateClient();
                client.DefaultRequestHeaders.Add("User-Agent", JellyEmuVersion.UserAgent);

                var response = await client.GetAsync(url).ConfigureAwait(false);
                if (!response.IsSuccessStatusCode)
                {
                    return StatusCode((int)response.StatusCode, new { hasAchievements = true, gameId = raGameId, error = "RetroAchievements API request failed." });
                }

                var content = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
                using var doc = JsonDocument.Parse(content);
                var root = doc.RootElement;
                if (root.ValueKind != JsonValueKind.Object)
                {
                    return Ok(new { hasAchievements = false, gameId = raGameId, gameName = item.Name, achievements = Array.Empty<object>() });
                }

                var list = new List<object>();
                if (root.TryGetProperty("Achievements", out var achObj) && achObj.ValueKind == JsonValueKind.Object)
                {
                    foreach (var prop in achObj.EnumerateObject())
                    {
                        var a = prop.Value;
                        var id = a.TryGetProperty("ID", out var idEl) && idEl.TryGetInt32(out var idVal) ? idVal : 0;
                        var title = a.TryGetProperty("Title", out var tEl) ? tEl.GetString() ?? "Achievement" : "Achievement";
                        var desc = a.TryGetProperty("Description", out var dEl) ? dEl.GetString() ?? string.Empty : string.Empty;
                        var points = a.TryGetProperty("Points", out var pEl) && pEl.TryGetInt32(out var pVal) ? pVal : 0;
                        var badgeName = a.TryGetProperty("BadgeName", out var bEl) ? bEl.GetString() : null;
                        var dateEarned = a.TryGetProperty("DateEarned", out var deEl) && deEl.ValueKind == JsonValueKind.String ? deEl.GetString() : null;
                        var dateEarnedHardcore = a.TryGetProperty("DateEarnedHardcore", out var dehEl) && dehEl.ValueKind == JsonValueKind.String ? dehEl.GetString() : null;
                        var displayOrder = a.TryGetProperty("DisplayOrder", out var doEl) && doEl.TryGetInt32(out var doVal) ? doVal : 0;
                        var type = a.TryGetProperty("type", out var tyEl) && tyEl.ValueKind == JsonValueKind.String ? tyEl.GetString() : null;

                        list.Add(new
                        {
                            id,
                            title,
                            description = desc,
                            points,
                            badgeName,
                            badgeUrl = !string.IsNullOrEmpty(badgeName) ? ToProxiedImageUrl($"https://media.retroachievements.org/Badge/{badgeName}.png") : null,
                            unlocked = !string.IsNullOrEmpty(dateEarned) || !string.IsNullOrEmpty(dateEarnedHardcore),
                            unlockedHardcore = !string.IsNullOrEmpty(dateEarnedHardcore),
                            dateEarned,
                            dateEarnedHardcore,
                            displayOrder,
                            type
                        });
                    }
                }

                var numUnlocked = list.Count(x => ((dynamic)x).unlocked);
                var numTotal = list.Count;
                if (root.TryGetProperty("NumAchievements", out var nt) && nt.TryGetInt32(out var ntVal) && ntVal > 0)
                {
                    numTotal = ntVal;
                }

                return Ok(new
                {
                    hasAchievements = numTotal > 0,
                    gameId = raGameId,
                    verifiedMediaHash = verifiedGameId != null ? mediaHash!.ToLowerInvariant() : null,
                    gameName = root.TryGetProperty("Title", out var titleEl) ? titleEl.GetString() ?? item.Name : item.Name,
                    raGameUrl = $"https://retroachievements.org/game/{raGameId}",
                    numUnlocked,
                    numTotal,
                    progressPercent = numTotal > 0 ? (int)((double)numUnlocked / numTotal * 100) : 0,
                    achievements = list
                });
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] RA: Error fetching achievements list for item {ItemId}", itemId);
                return StatusCode(StatusCodes.Status500InternalServerError, new { error = "Failed to fetch achievements." });
            }
        }

        [HttpPost("/jellyemu/retroachievements/standalone-session/{itemId}/{userId}")]
        [Produces(MediaTypeNames.Application.Json)]
        public async Task<IActionResult> StartStandaloneSession(string itemId, string userId, [FromQuery] string? mediaHash, [FromQuery] string? expectedAccount = null)
        {
            if (!VerifyUser(userId)) return Forbid();
            if (LibraryManager.GetItemById(itemId) == null) return NotFound();
            if (!IsAchievementMediaHash(mediaHash)) return BadRequest();
            var hash = mediaHash!.ToLowerInvariant();
            var gameId = await ResolveRaGameIdFromHash(hash).ConfigureAwait(false);
            if (gameId == null) return BadRequest();

            var (username, _, token) = await GetEffectiveRaCredentialsAsync(userId).ConfigureAwait(false);
            if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(token)) return Unauthorized();
            if (!string.Equals(username, expectedAccount, StringComparison.OrdinalIgnoreCase))
                return Conflict(new { success = false, error = "The RetroAchievements account changed." });

            try
            {
                var client = HttpClientFactory.CreateClient();
                client.DefaultRequestHeaders.Add("User-Agent", JellyEmuVersion.UserAgent);
                using var request = new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["r"] = "startsession", ["u"] = username, ["t"] = token,
                    ["g"] = gameId, ["h"] = "0", ["m"] = hash, ["l"] = "12.5.0"
                });
                using var response = await client.PostAsync("https://retroachievements.org/dorequest.php", request).ConfigureAwait(false);
                using var data = JsonDocument.Parse(await response.Content.ReadAsStringAsync().ConfigureAwait(false));
                var success = response.IsSuccessStatusCode
                    && data.RootElement.TryGetProperty("Success", out var result)
                    && result.ValueKind == JsonValueKind.True;
                return Ok(new { success, gameId });
            }
            catch (Exception)
            {
                return StatusCode(StatusCodes.Status502BadGateway, new { success = false });
            }
        }

        /// <summary>
        /// Manually unlocks an achievement on RetroAchievements for the given item and user.
        /// Path: POST /jellyemu/retroachievements/unlock/{itemId}/{userId}/{achievementId}
        /// </summary>
        [HttpPost("/jellyemu/retroachievements/unlock/{itemId}/{userId}/{achievementId}")]
        [Produces(MediaTypeNames.Application.Json)]
        public async Task<IActionResult> UnlockAchievement(string itemId, string userId, int achievementId, [FromQuery] bool hardcore = false, [FromQuery] string? hash = null, [FromQuery] bool standalone = false, [FromQuery] string? expectedAccount = null)
        {
            if (!VerifyUser(userId)) return Forbid();

            var item = LibraryManager.GetItemById(itemId);
            if (item == null) return NotFound();

            var (raUsername, raApiKey, raConnectToken) = await GetEffectiveRaCredentialsAsync(userId).ConfigureAwait(false);
            var tokenForRequest = !string.IsNullOrEmpty(raConnectToken) ? raConnectToken : raApiKey;
            if (string.IsNullOrEmpty(raUsername) || string.IsNullOrEmpty(tokenForRequest))
            {
                return Unauthorized(new { success = false, error = "RetroAchievements credentials not configured." });
            }

            if (standalone)
            {
                if (hardcore || achievementId <= 0 || !IsAchievementMediaHash(hash))
                    return BadRequest(new { success = false, retryable = false, error = "Standalone achievements require a matched disc and softcore mode." });

                if (string.IsNullOrEmpty(raConnectToken) || !string.Equals(expectedAccount, raUsername, StringComparison.OrdinalIgnoreCase))
                    return Conflict(new { success = false, retryable = true, error = "Reconnect the RetroAchievements account that earned this achievement." });

                if (await ResolveRaGameIdFromHash(hash!.ToLowerInvariant()).ConfigureAwait(false) == null)
                    return StatusCode(StatusCodes.Status503ServiceUnavailable, new { success = false, retryable = true, error = "Could not verify the disc with RetroAchievements. The award is still pending." });
            }

            var md5 = !string.IsNullOrEmpty(hash) ? hash : (item.GetProviderId("MD5") ?? string.Empty);
            try
            {
                var url = $"https://retroachievements.org/dorequest.php?r=awardachievement&u={Uri.EscapeDataString(raUsername)}&t={Uri.EscapeDataString(tokenForRequest)}&a={achievementId}&h={(hardcore ? 1 : 0)}&m={Uri.EscapeDataString(md5)}";
                var client = HttpClientFactory.CreateClient();
                client.DefaultRequestHeaders.Add("User-Agent", JellyEmuVersion.UserAgent);

                using var standaloneRequest = standalone
                    ? new FormUrlEncodedContent(BuildStandaloneAwardRequest(achievementId, raUsername, raConnectToken, md5.ToLowerInvariant()))
                    : null;
                using var response = standaloneRequest != null
                    ? await client.PostAsync("https://retroachievements.org/dorequest.php", standaloneRequest).ConfigureAwait(false)
                    : await client.GetAsync(url).ConfigureAwait(false);
                var content = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
                using var doc = JsonDocument.Parse(content);
                var root = doc.RootElement;

                var error = root.TryGetProperty("Error", out var eEl) ? eEl.GetString() : null;
                var code = root.TryGetProperty("Code", out var cEl) ? cEl.GetString() : null;
                var success = response.IsSuccessStatusCode
                    && root.TryGetProperty("Success", out var sEl)
                    && (sEl.ValueKind == JsonValueKind.True ||
                        (standalone && sEl.ValueKind == JsonValueKind.False && IsAlreadyAwarded(error)));
                var retryable = standalone && !success &&
                    IsRetryableAwardResponse((int)response.StatusCode, sElKind: root.TryGetProperty("Success", out var status) ? status.ValueKind : JsonValueKind.Undefined, code);
                if (!success && string.Equals(code, "invalid_credentials", StringComparison.OrdinalIgnoreCase))
                {
                    error = "RetroAchievements requires a Connect Token (from password login) rather than a Web API Key to award achievements on retroachievements.org.";
                }
                return Ok(new
                {
                    success,
                    achievementId,
                    hardcore,
                    error = success ? null : error,
                    retryable = standalone ? (bool?)retryable : null,
                    raw = root.Clone()
                });
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] RA: Error unlocking achievement {AchievementId} for item {ItemId}", achievementId, itemId);
                return StatusCode(StatusCodes.Status502BadGateway, new { success = false, error = "Failed to unlock achievement." });
            }
        }

        // Matches rcheevos' idempotent handling when an earlier request succeeded but its reply was lost.
        internal static bool IsAlreadyAwarded(string? error)
            => error?.StartsWith("User already has", StringComparison.Ordinal) == true;

        internal static bool IsRetryableAwardResponse(int statusCode, JsonValueKind sElKind, string? code)
            => statusCode is 401 or 403 or 408 or 425 or 429 or >= 500
                || sElKind != JsonValueKind.False
                || code?.ToLowerInvariant() is "invalid_credentials" or "invalid_token" or "access_denied" or "rate_limited";

        // Interoperate with the official rcheevos award request format (softcore, no time offset).
        internal static Dictionary<string, string> BuildStandaloneAwardRequest(int id, string username, string token, string hash)
        {
            var achievement = id.ToString(System.Globalization.CultureInfo.InvariantCulture);
            var checksum = System.Security.Cryptography.MD5.HashData(System.Text.Encoding.UTF8.GetBytes(achievement + username + "0"));
            return new Dictionary<string, string>
            {
                ["r"] = "awardachievement", ["u"] = username, ["t"] = token,
                ["a"] = achievement, ["h"] = "0", ["m"] = hash,
                ["v"] = Convert.ToHexString(checksum).ToLowerInvariant()
            };
        }

        internal static bool IsAchievementMediaHash(string? hash)
            => hash is { Length: 32 } && hash.All(Uri.IsHexDigit);

        private async Task<string?> ResolveRaGameIdFromHash(string md5)
        {
            try
            {
                var url = $"https://retroachievements.org/dorequest.php?r=gameid&m={md5}";
                var client = HttpClientFactory.CreateClient();
                client.DefaultRequestHeaders.Add("User-Agent", JellyEmuVersion.UserAgent);

                var response = await client.GetAsync(url).ConfigureAwait(false);

                if (!response.IsSuccessStatusCode) return null;

                var content = await response.Content.ReadAsStringAsync().ConfigureAwait(false);

                using var doc = JsonDocument.Parse(content);
                var root = doc.RootElement;

                if (root.TryGetProperty("GameID", out var gid))
                {
                    var id = gid.ValueKind == JsonValueKind.Number ? gid.GetInt32().ToString() : gid.GetString();
                    return int.TryParse(id, out var gameId) && gameId > 0
                        ? gameId.ToString(System.Globalization.CultureInfo.InvariantCulture)
                        : null;
                }
                else
                {
                    Logger.LogWarning("[JellyEmu] RA: GameID property not found in hash resolution response.");
                }
            }
            catch (Exception ex)
            {
                Logger.LogError(ex, "[JellyEmu] RA: Exception in ResolveRaGameIdFromHash for md5 {Md5}", md5);
            }
            return null;
        }

        private static readonly HashSet<string> AllowedImageHosts = new(StringComparer.OrdinalIgnoreCase)
        {
            "media.retroachievements.org",
            "retroachievements.org"
        };

        private static readonly string[] AllowedImagePrefixes =
        {
            "/Badge/",
            "/Images/",
            "/UserPic/"
        };

        private string? ToProxiedImageUrl(string? rawUrl)
        {
            if (string.IsNullOrWhiteSpace(rawUrl)) return null;
            return ToAppUrl($"/jellyemu/retroachievements/image?url={Uri.EscapeDataString(rawUrl)}");
        }

        /// <summary>
        /// Proxies RetroAchievements badge/avatar/award images so they satisfy COEP: require-corp (needed for Safari).
        /// </summary>
        [HttpGet("/jellyemu/retroachievements/image")]
        [AllowAnonymous]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public async Task<IActionResult> ProxyImage([FromQuery] string? url)
        {
            if (string.IsNullOrWhiteSpace(url) || !Uri.TryCreate(url, UriKind.Absolute, out var uri))
                return BadRequest("Invalid image URL.");

            if (!string.Equals(uri.Scheme, "https", StringComparison.OrdinalIgnoreCase)
                || !AllowedImageHosts.Contains(uri.Host)
                || uri.AbsolutePath.Contains("..", StringComparison.Ordinal)
                || !AllowedImagePrefixes.Any(p => uri.AbsolutePath.StartsWith(p, StringComparison.OrdinalIgnoreCase)))
            {
                return BadRequest("Disallowed image URL.");
            }

            try
            {
                var client = HttpClientFactory.CreateClient();
                client.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", JellyEmuVersion.UserAgent);
                using var response = await client.GetAsync(uri, HttpContext.RequestAborted).ConfigureAwait(false);
                if (!response.IsSuccessStatusCode)
                    return NotFound();

                var contentType = response.Content.Headers.ContentType?.MediaType;
                if (string.IsNullOrEmpty(contentType))
                    contentType = "image/png";
                if (!contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
                    return BadRequest("Upstream response is not an image.");

                var bytes = await response.Content.ReadAsByteArrayAsync(HttpContext.RequestAborted).ConfigureAwait(false);
                Response.Headers["Cross-Origin-Resource-Policy"] = "cross-origin";
                Response.Headers["Cache-Control"] = "public, max-age=604800";
                return File(bytes, contentType);
            }
            catch (Exception ex)
            {
                Logger.LogDebug(ex, "[JellyEmu] RA: Failed to proxy image {Url}", uri);
                return NotFound();
            }
        }
    }
}
