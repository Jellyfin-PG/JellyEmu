using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;
using JellyEmu.Services;
using Jellyfin.Data.Enums;
using LiteDB;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Net;
using MediaBrowser.Controller.Configuration;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Entities;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace JellyEmu.Controllers
{
    /// <summary>
    /// Serves the public, read-only Cartridge Select showcase embed widget and its static/read-only artwork.
    /// No authentication is required for the showcase HTML or cover art; no mutation endpoints exist here.
    /// </summary>
    [ApiController]
    public class JellyEmuShowcaseController : JellyEmuBaseController
    {
        private const string TemplateResourceName = "JellyEmu.Templates.jellyemu-cartridge-select.html";
        private static readonly Regex ShowcaseJsonRegex = new(
            @"(<script\s+type=""application/json""\s+id=""jellyemu-showcase-data"">)(.*?)(</script>)",
            RegexOptions.Singleline | RegexOptions.Compiled);

        private readonly IServerConfigurationManager _serverConfigManager;

        public JellyEmuShowcaseController(
            ILibraryManager libraryManager,
            IApplicationPaths appPaths,
            ILogger<JellyEmuShowcaseController> logger,
            JellyEmuEjsManager ejsManager,
            JellyEmuSessionService sessionService,
            IHttpClientFactory httpClientFactory,
            IServerConfigurationManager serverConfigManager)
            : base(libraryManager, appPaths, logger, ejsManager, sessionService, httpClientFactory)
        {
            _serverConfigManager = serverConfigManager;
        }

        private sealed class ShowcaseState
        {
            public required object Snapshot { get; init; }
            public required Dictionary<string, string> ArtworkPaths { get; init; }
            public required string MetaTitle { get; init; }
            public required string MetaDescription { get; init; }
            public required bool HasPrimaryArt { get; init; }
        }

        private static readonly string[] SlotNames =
        {
            "game_1", "game_2", "game_3", "game_4", "game_5"
        };

        /// <summary>
        /// Public, read-only HTML embed widget showing collection totals and top 5 most-played games.
        /// Path: GET /jellyemu/embed/showcase
        /// </summary>
        [HttpGet("/jellyemu/embed/showcase")]
        [AllowAnonymous]
        [Produces("text/html")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status500InternalServerError)]
        public IActionResult GetShowcaseEmbed()
        {
            if (!(Plugin.Instance?.Configuration.EnablePublicShowcase ?? true))
            {
                return NotFound("Public showcase embed is disabled.");
            }

            var assembly = typeof(JellyEmuShowcaseController).Assembly;
            using var stream = assembly.GetManifestResourceStream(TemplateResourceName);
            if (stream == null)
            {
                Logger.LogError("[JellyEmu] Showcase embed template not found at {ResourceName}", TemplateResourceName);
                return StatusCode(StatusCodes.Status500InternalServerError, "Showcase template resource is missing.");
            }

            using var reader = new StreamReader(stream);
            var html = reader.ReadToEnd();

            var state = BuildShowcaseState();
            var rawJson = System.Text.Json.JsonSerializer.Serialize(state.Snapshot);
            // Escape HTML-sensitive characters inside <script type="application/json">
            var safeJson = rawJson
                .Replace("<", "\\u003c", StringComparison.Ordinal)
                .Replace(">", "\\u003e", StringComparison.Ordinal)
                .Replace("&", "\\u0026", StringComparison.Ordinal);

            var renderedHtml = ShowcaseJsonRegex.Replace(
                html,
                m => m.Groups[1].Value + "\n" + safeJson + "\n" + m.Groups[3].Value,
                1);

            var publicBaseUrl = ResolvePublicJellyfinBaseUrl();
            var embedUrl = $"{publicBaseUrl}/jellyemu/embed/showcase";
            var imageUrl = state.HasPrimaryArt ? $"{publicBaseUrl}/jellyemu/embed/showcase/art/game_1" : string.Empty;
            var encTitle = WebUtility.HtmlEncode(state.MetaTitle);
            var encDesc = WebUtility.HtmlEncode(state.MetaDescription);
            var encUrl = WebUtility.HtmlEncode(embedUrl);
            var encImg = WebUtility.HtmlEncode(imageUrl);

            var metaTags = string.Join("\n", new[]
            {
                "<meta name=\"theme-color\" content=\"#ffb840\">",
                "<meta property=\"og:type\" content=\"website\">",
                "<meta property=\"og:site_name\" content=\"JellyEmu\">",
                $"<meta property=\"og:title\" content=\"{encTitle}\">",
                $"<meta property=\"og:description\" content=\"{encDesc}\">",
                $"<meta property=\"og:url\" content=\"{encUrl}\">",
                state.HasPrimaryArt ? $"<meta property=\"og:image\" content=\"{encImg}\">" : string.Empty,
                $"<meta name=\"twitter:card\" content=\"{(state.HasPrimaryArt ? "summary_large_image" : "summary")}\">",
                $"<meta name=\"twitter:title\" content=\"{encTitle}\">",
                $"<meta name=\"twitter:description\" content=\"{encDesc}\">",
                state.HasPrimaryArt ? $"<meta name=\"twitter:image\" content=\"{encImg}\">" : string.Empty
            }.Where(s => !string.IsNullOrEmpty(s)));

            renderedHtml = renderedHtml.Replace("</head>", $"{metaTags}\n</head>", StringComparison.OrdinalIgnoreCase);

            Response.Headers["Referrer-Policy"] = "no-referrer";
            Response.Headers["Cache-Control"] = "public, max-age=60";
            return Content(renderedHtml, "text/html; charset=utf-8");
        }

        /// <summary>
        /// Public, read-only cover artwork endpoint for top-5 showcase slots (game_1..game_5).
        /// Uses opaque slot names so internal Jellyfin item UUIDs are never exposed.
        /// Path: GET /jellyemu/embed/showcase/art/{slot}
        /// </summary>
        [HttpGet("/jellyemu/embed/showcase/art/{slot}")]
        [AllowAnonymous]
        [ProducesResponseType(StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status404NotFound)]
        public IActionResult GetShowcaseArtwork(string slot)
        {
            if (!(Plugin.Instance?.Configuration.EnablePublicShowcase ?? true))
            {
                return NotFound();
            }

            if (string.IsNullOrWhiteSpace(slot) || !SlotNames.Contains(slot, StringComparer.OrdinalIgnoreCase))
            {
                return NotFound();
            }

            var state = BuildShowcaseState();
            if (!state.ArtworkPaths.TryGetValue(slot, out var imagePath) ||
                string.IsNullOrWhiteSpace(imagePath) ||
                !System.IO.File.Exists(imagePath))
            {
                return NotFound();
            }

            var ext = Path.GetExtension(imagePath).ToLowerInvariant();
            var contentType = ext switch
            {
                ".jpg" or ".jpeg" => "image/jpeg",
                ".png" => "image/png",
                ".webp" => "image/webp",
                ".gif" => "image/gif",
                ".svg" => "image/svg+xml",
                _ => "application/octet-stream"
            };

            Response.Headers["Cross-Origin-Resource-Policy"] = "cross-origin";
            Response.Headers["Cache-Control"] = "public, max-age=300";
            Response.Headers["Referrer-Policy"] = "no-referrer";
            return PhysicalFile(imagePath, contentType);
        }

        /// <summary>
        /// Returns the configured public Jellyfin URL and ready-to-copy iframe embed code for the Statistics tab.
        /// Path: GET /jellyemu/embed/showcase/config
        /// </summary>
        [HttpGet("/jellyemu/embed/showcase/config")]
        [Authorize]
        [Produces("application/json")]
        [ProducesResponseType(StatusCodes.Status200OK)]
        public IActionResult GetShowcaseEmbedConfig()
        {
            var publicBaseUrl = ResolvePublicJellyfinBaseUrl();
            var embedUrl = $"{publicBaseUrl}/jellyemu/embed/showcase";
            var iframeHtml =
                $"<iframe src=\"{embedUrl}\" title=\"JellyEmu cartridge select\" style=\"width:100%;height:850px;border:0\" loading=\"lazy\" referrerpolicy=\"no-referrer\"></iframe>";

            return Ok(new
            {
                enabled = Plugin.Instance?.Configuration.EnablePublicShowcase ?? true,
                publicBaseUrl,
                embedUrl,
                iframeHtml
            });
        }

        private ShowcaseState BuildShowcaseState()
        {
            const string cacheKey = "jellyemu:showcase:state:v2";
            if (CacheService.TryGetValue<ShowcaseState>(cacheKey, out var cached) && cached != null)
            {
                return cached;
            }

            var query = new InternalItemsQuery
            {
                IncludeItemTypes = new[] { BaseItemKind.Book },
                Recursive = true
            };

            var gameItems = LibraryManager.GetItemList(query)
                .Where(IsJellyEmuItem)
                .ToList();

            var systems = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var item in gameItems)
            {
                var sys = ResolvePlatformTag(item);
                if (!string.IsNullOrWhiteSpace(sys) && !sys.Equals("Unknown", StringComparison.OrdinalIgnoreCase))
                {
                    systems.Add(sys);
                }
            }

            long grandTotalSeconds = 0;
            var topGames = new List<object>();
            var artworkPaths = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            string? topTitle = null;
            long topSeconds = 0;

            try
            {
                EnsureDatabaseCreated();
                List<PlaytimeEntry> allEntries;
                lock (PlaytimeDbLock)
                {
                    using var db = new LiteDatabase(GetPlaytimeConnectionString());
                    var col = db.GetCollection<PlaytimeEntry>("Playtime");
                    allEntries = col.FindAll().ToList();
                }

                grandTotalSeconds = allEntries.Sum(x => x.Seconds);

                var topAggregates = allEntries
                    .GroupBy(x => x.ItemId)
                    .Select(g => new { ItemId = g.Key, Seconds = g.Sum(x => x.Seconds) })
                    .Where(g => g.Seconds > 0)
                    .OrderByDescending(g => g.Seconds)
                    .Take(SlotNames.Length)
                    .ToList();

                var slotIndex = 0;
                foreach (var entry in topAggregates)
                {
                    if (slotIndex >= SlotNames.Length) break;

                    BaseItem? item = null;
                    if (Guid.TryParse(entry.ItemId, out var guid))
                    {
                        item = LibraryManager.GetItemById(guid);
                    }
                    else
                    {
                        item = LibraryManager.GetItemById(entry.ItemId);
                    }

                    if (item == null) continue;

                    var sys = ResolvePlatformTag(item);
                    var systemName = !string.IsNullOrWhiteSpace(sys) && !sys.Equals("Unknown", StringComparison.OrdinalIgnoreCase)
                        ? sys
                        : string.Empty;

                    string? artworkUrl = null;
                    var imageInfo = item.GetImageInfo(ImageType.Primary, 0);
                    if (imageInfo != null && !string.IsNullOrWhiteSpace(imageInfo.Path) && System.IO.File.Exists(imageInfo.Path))
                    {
                        var slotName = SlotNames[slotIndex];
                        artworkPaths[slotName] = imageInfo.Path;
                        artworkUrl = ToAppUrl($"jellyemu/embed/showcase/art/{slotName}");
                    }

                    topGames.Add(new
                    {
                        title = item.Name,
                        system = systemName,
                        seconds = entry.Seconds,
                        artwork = artworkUrl
                    });
                    if (slotIndex == 0)
                    {
                        topTitle = item.Name;
                        topSeconds = entry.Seconds;
                    }
                    slotIndex++;
                }
            }
            catch (Exception ex)
            {
                Logger.LogWarning(ex, "[JellyEmu] Failed to build showcase playtime snapshot.");
            }

            var snapshot = new
            {
                demo = false,
                title = "JellyEmu Collection",
                totalGames = gameItems.Count,
                systems = systems.Count,
                totalPlaySeconds = grandTotalSeconds,
                topGames
            };

            static string FormatElapsed(long secs)
            {
                if (secs >= 3600) return $"{secs / 3600.0:0.#}h";
                if (secs >= 60) return $"{secs / 60}m";
                return $"{secs}s";
            }

            var metaDesc = !string.IsNullOrWhiteSpace(topTitle)
                ? $"#1: {topTitle} ({FormatElapsed(topSeconds)}) · {gameItems.Count:N0} games across {systems.Count:N0} systems · {FormatElapsed(grandTotalSeconds)} played"
                : $"{gameItems.Count:N0} games across {systems.Count:N0} systems";

            var state = new ShowcaseState
            {
                Snapshot = snapshot,
                ArtworkPaths = artworkPaths,
                MetaTitle = "JellyEmu Collection",
                MetaDescription = metaDesc,
                HasPrimaryArt = artworkPaths.ContainsKey("game_1")
            };

            CacheService.Set(cacheKey, state, slidingExpiration: TimeSpan.FromMinutes(2));
            return state;
        }

        private static bool IsJellyEmuItem(BaseItem item)
        {
            return item.Tags != null && item.Tags.Contains("JellyEmu", StringComparer.OrdinalIgnoreCase);
        }

        private string ResolvePublicJellyfinBaseUrl()
        {
            try
            {
                var netConfig = _serverConfigManager.GetNetworkConfiguration();
                var baseUrlPath = (netConfig?.BaseUrl ?? string.Empty).Trim().Trim('/');
                var pathSuffix = string.IsNullOrEmpty(baseUrlPath) ? string.Empty : $"/{baseUrlPath}";

                var published = netConfig?.PublishedServerUriBySubnet;
                if (published != null && published.Length > 0)
                {
                    string? fallbackCandidate = null;
                    foreach (var entry in published)
                    {
                        if (string.IsNullOrWhiteSpace(entry)) continue;
                        var raw = entry.Trim();
                        var eqIdx = raw.IndexOf('=');
                        var subnet = eqIdx > 0 ? raw[..eqIdx].Trim() : string.Empty;
                        var uriPart = (eqIdx >= 0 ? raw[(eqIdx + 1)..] : raw).Trim().TrimEnd('/');

                        if (!Uri.TryCreate(uriPart, UriKind.Absolute, out var parsed) ||
                            (parsed.Scheme != Uri.UriSchemeHttp && parsed.Scheme != Uri.UriSchemeHttps))
                        {
                            continue;
                        }

                        var formatted = $"{parsed.GetLeftPart(UriPartial.Authority)}{pathSuffix}".TrimEnd('/');
                        if (subnet.Equals("all", StringComparison.OrdinalIgnoreCase) ||
                            subnet.Equals("0.0.0.0/0", StringComparison.OrdinalIgnoreCase) ||
                            string.IsNullOrEmpty(subnet))
                        {
                            return formatted;
                        }
                        fallbackCandidate ??= formatted;
                    }

                    if (!string.IsNullOrEmpty(fallbackCandidate))
                    {
                        return fallbackCandidate;
                    }
                }
            }
            catch (Exception ex)
            {
                Logger.LogDebug(ex, "[JellyEmu] Could not read Jellyfin NetworkConfiguration for public URL.");
            }

            var reqBase = $"{Request.Scheme}://{Request.Host}{Request.PathBase}".TrimEnd('/');
            return reqBase;
        }
    }
}
