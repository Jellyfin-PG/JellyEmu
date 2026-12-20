using System.Net.Mime;
using System.Text.Encodings.Web;
using JellyEmu.Services;
using JellyEmu.Utilities;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;
using MediaBrowser.Model.Entities;
using Scriban;

namespace JellyEmu.Controllers
{
    /// <summary>
    /// Serves the EmulatorJS HTML play page, ROM files, and core resolution.
    /// Routes: /jellyemu/play/*, /jellyemu/rom/*, /jellyemu/core/*
    /// </summary>
    public class JellyEmuPlayController : JellyEmuBaseController
    {
        public JellyEmuPlayController(
            ILibraryManager libraryManager,
            IApplicationPaths appPaths,
            ILogger<JellyEmuPlayController> logger,
            JellyEmuEjsManager ejsManager,
            JellyEmuSessionService sessionService,
            IHttpClientFactory httpClientFactory)
            : base(libraryManager, appPaths, logger, ejsManager, sessionService, httpClientFactory) { }

        [HttpGet("/jellyemu/play/{itemId}")]

        public async Task<IActionResult> Play(string itemId, [FromQuery] string? userId, [FromQuery] int? slot, [FromQuery] string? core)

        {

            if (!IsValidId(itemId) || (!string.IsNullOrEmpty(userId) && !IsValidId(userId)))

                return BadRequest("Invalid item or user ID.");



            var item = LibraryManager.GetItemById(itemId);

            if (item == null) return NotFound();



            var resolvedCore = ResolveCore(item, userId, core);

            return await PlayRetroKit(item, userId, slot, resolvedCore);

        }


        private async Task<IActionResult> PlayRetroKit(MediaBrowser.Controller.Entities.BaseItem item, string? userId, int? slot, string? resolvedCore)
        {
            var itemId = item.Id.ToString("N");
            var platformTag = ResolvePlatformTag(item);
            var isDirectoryItem = !string.IsNullOrEmpty(item.Path) && Directory.Exists(item.Path);
            var isCueItem = !string.IsNullOrEmpty(item.Path) && item.Path.EndsWith(".cue", StringComparison.OrdinalIgnoreCase);
            var isM3u = !string.IsNullOrEmpty(item.Path) && (item.Path.EndsWith(".m3u", StringComparison.OrdinalIgnoreCase) || item.Path.EndsWith(".j3u", StringComparison.OrdinalIgnoreCase));

            var effectivePath = !string.IsNullOrEmpty(item.Path) ? RomExtensions.EffectiveRomPath(item.Path) : string.Empty;
            var ext = !string.IsNullOrEmpty(effectivePath) && !Directory.Exists(effectivePath)
                ? Path.GetExtension(effectivePath)
                : ".bin";
            if (isDirectoryItem && string.IsNullOrEmpty(Path.GetExtension(effectivePath)))
            {
                var fileService = HttpContext.RequestServices.GetService(typeof(JellyEmuFileService)) as JellyEmuFileService;
                var dirFiles = fileService?.ResolveAllRomFiles(item.Path) ?? new List<string>();
                if (dirFiles.Count > 0)
                {
                    var primaryDirFile = dirFiles
                        .OrderBy(p => Path.GetExtension(p).Equals(".jstream", StringComparison.OrdinalIgnoreCase)
                            ? 0
                            : (Path.GetExtension(p).Equals(".cue", StringComparison.OrdinalIgnoreCase)
                                ? 1
                                : (PlatformResolver.AllRomExtensions.Contains(Path.GetExtension(p)) ? 2 : 3)))
                        .First();
                    ext = Path.GetExtension(primaryDirFile);
                }
            }
            if (string.IsNullOrEmpty(ext)) ext = ".bin";

            var filename = !string.IsNullOrEmpty(item.Path) ? Path.GetFileNameWithoutExtension(item.Path.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)) : itemId;
            var cleanFilename = CleanCosmeticFilename(filename);
            if (string.IsNullOrWhiteSpace(cleanFilename)) cleanFilename = itemId;

            var romUrl = ToAppUrl($"jellyemu/rom/{itemId}/{cleanFilename}{ext}");
            if (!string.IsNullOrEmpty(userId)) romUrl += $"?userId={userId}";

            var hasAdditionalFiles = isDirectoryItem || isCueItem || isM3u;
            var hasSaves = !string.IsNullOrEmpty(userId);
            var effectivePrefs = hasSaves
                ? await PreferenceService.GetEffectivePreferencesAsync(userId!, platformTag)
                : JellyEmuPreferenceService.SystemDefaults;

            var activeSlot = Math.Max(1, slot ?? 1);
            var activeShader = effectivePrefs.Shader ?? "crt-easymode";
            var videoRotation = effectivePrefs.VideoRotation;
            var saveGetUrl = hasSaves ? ToAppUrl($"jellyemu/save/{itemId}/{userId}") : "";
            var savePostUrl = hasSaves ? ToAppUrl($"jellyemu/save/{itemId}/{userId}") : "";

            var igdbId = item.GetProviderId("IGDB");
            int numericGameId;
            if (!int.TryParse(igdbId, out numericGameId) || numericGameId <= 0)
            {
                numericGameId = (item.Id.GetHashCode() & 0x7FFFFFFF);
                if (numericGameId == 0) numericGameId = 1;
            }

            var netplayServer = ToAppUrl("jellyemu/netplay");
            var netplayIceServers = Plugin.Instance?.Configuration.NetplayIceServers ?? string.Empty;
            var netplayIceServersJson = System.Text.Json.JsonSerializer.Serialize(netplayIceServers);
            const bool hasNetplay = true;

            var biosService = HttpContext.RequestServices.GetService(typeof(JellyEmuBiosService)) as JellyEmuBiosService;
            var relBiosList = biosService?.ResolveBiosRelativePaths(platformTag, resolvedCore ?? string.Empty) ?? new List<string>();
            var biosUrls = relBiosList
                .Where(r => !string.IsNullOrWhiteSpace(r))
                .Select(r => ToAppUrl($"jellyemu/bios/file/{r}"))
                .ToList();
            var biosUrl = biosUrls.FirstOrDefault() ?? string.Empty;
            var biosUrlsJson = System.Text.Json.JsonSerializer.Serialize(biosUrls);
            var dataBaseUrl = ToAppUrl("jellyemu/data");

            var availableCores = GetAvailableCoresForItem(item);
            var availableCoresJson = System.Text.Json.JsonSerializer.Serialize(availableCores.Select(c => new
            {
                id = c.Id,
                name = c.Name,
                needsThreads = c.NeedsThreads
            }));

            var inputService = HttpContext.RequestServices.GetService(typeof(JellyEmuInputService)) as JellyEmuInputService;
            var inputScheme = inputService?.GetScheme(!string.IsNullOrWhiteSpace(platformTag) ? platformTag : resolvedCore);
            var inputSchemeJson = inputScheme != null
                ? System.Text.Json.JsonSerializer.Serialize(inputScheme, new System.Text.Json.JsonSerializerOptions { PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase })
                : "null";

            var gameName = HtmlEncoder.Default.Encode(item.Name);

            var serverConfigMgr = HttpContext.RequestServices.GetService(typeof(MediaBrowser.Controller.Configuration.IServerConfigurationManager))
                as MediaBrowser.Controller.Configuration.IServerConfigurationManager;
            var uiLanguage = serverConfigMgr?.Configuration?.UICulture ?? string.Empty;

            var assembly = typeof(JellyEmuPlayController).Assembly;
            var resourceName = "JellyEmu.Templates.player.html";

            using Stream? stream = assembly.GetManifestResourceStream(resourceName);
            if (stream == null)
            {
                Logger.LogError("[JellyEmu] Player embedded template not found at {ResourceName}", resourceName);
                return StatusCode(StatusCodes.Status500InternalServerError, "Template resource is missing.");
            }

            using StreamReader reader = new StreamReader(stream);
            var templateContent = reader.ReadToEnd();
            var template = Template.Parse(templateContent);

            if (template.HasErrors)
            {
                var errors = string.Join(", ", template.Messages);
                Logger.LogError("[JellyEmu] Player template parse error: {Errors}", errors);
                return StatusCode(StatusCodes.Status500InternalServerError, "Error parsing Scriban template.");
            }

            var safeCore = MapLegacyCore(resolvedCore);
            if (string.IsNullOrEmpty(safeCore)) safeCore = "mgba";

            var coverUrl = item.HasImage(ImageType.Primary, 0)
                ? ToAppUrl($"Items/{itemId}/Images/Primary?maxWidth=480&quality=90")
                : string.Empty;
            var mediaFormat = ResolveMediaFormat(platformTag, ext);

            var html = template.Render(new
            {
                game_name = gameName,
                game_name_js = JsEnc(item.Name),
                cover_url = JsEnc(coverUrl),
                media_format = JsEnc(mediaFormat),
                base_url = JsEnc(GetPathBase()),
                item_id = JsEnc(itemId),
                user_id = JsEnc(userId),
                platform_tag = JsEnc(platformTag),
                core = JsEnc(safeCore),
                rom_url = JsEnc(romUrl),
                bios_url = JsEnc(biosUrl),
                bios_urls_json = biosUrlsJson,
                data_base_url = JsEnc(dataBaseUrl),
                available_cores_json = availableCoresJson,
                input_scheme_json = inputSchemeJson,
                player_canvas_id = inputScheme?.Id == "dos" ? "canvas" : "retrokit-canvas",
                save_get_url = JsEnc(saveGetUrl),
                save_post_url = JsEnc(savePostUrl),
                active_slot = activeSlot,
                slot_value = slot ?? 0,
                is_m3u = isM3u,
                has_additional_files = hasAdditionalFiles,
                has_netplay = hasNetplay,
                netplay_server = JsEnc(netplayServer),
                netplay_ice_servers_json = netplayIceServersJson,
                game_id = numericGameId,
                retro_achievements_game_id_json = System.Text.Json.JsonSerializer.Serialize(
                    ParseRetroAchievementsGameId(item.GetProviderId("RetroAchievements"))),
                active_shader = JsEnc(activeShader),
                scale = JsEnc(effectivePrefs.Scale ?? "auto"),
                video_rotation = videoRotation,
                show_fps = JsEnc(effectivePrefs.ShowFps ?? "0"),
                show_debug_overlay = JsEnc(effectivePrefs.ShowDebugOverlay ?? "0"),
                ffrate = JsEnc(effectivePrefs.FfRate ?? "3"),
                smrate = JsEnc(effectivePrefs.SmRate ?? "3"),
                volume = SafeNumericString(effectivePrefs.Volume, "1"),
                mute = SafeBoolFlag(effectivePrefs.Mute),
                audio_eq_json = SafeJsonObject(effectivePrefs.AudioEq, "{}"),
                virtual_gamepad = JsEnc(effectivePrefs.VirtualGamepad),
                virtual_gamepad_lefty = JsEnc(effectivePrefs.VirtualGamepadLefty),
                screenshots_to_library = !string.IsNullOrWhiteSpace(Plugin.Instance?.Configuration.ScreenshotsFolder),
                clips_to_library = !string.IsNullOrWhiteSpace(Plugin.Instance?.Configuration.ClipsFolder),
                ui_language = JsEnc(uiLanguage),
                version = JsEnc(JellyEmuVersion.Value)
            });

            ApplyCrossOriginIsolationHeaders();
            return Content(html, MediaTypeNames.Text.Html);
        }

        private static string ResolveMediaFormat(string? platformTag, string? ext)
        {
            var tag = (platformTag ?? string.Empty).Trim().ToLowerInvariant();
            var e = (ext ?? string.Empty).Trim().ToLowerInvariant();

            if (tag == "psp" || tag == "playstation portable")
                return "umd";

            if (tag is "playstation" or "playstation 2" or "ps2" or "sega saturn" or "sega cd" or "3do" or "pc-fx" or "dreamcast" or "gamecube" or "wii")
                return "disc";

            if ((tag == "turbografx-16" || tag == "pc engine") && (e == ".cue" || e == ".chd" || e == ".iso" || e == ".bin"))
                return "disc";

            if (tag is "game boy" or "game boy color" or "game boy advance" or "nintendo ds" or "nintendo 3ds" or "game gear" or "atari lynx" or "wonderswan" or "neogeo pocket")
                return "handheld";

            if (tag is "arcade" or "mame 2003")
                return "arcade";

            if (tag is "dos" or "commodore amiga" or "commodore 64" or "commodore 128" or "commodore pet" or "commodore plus/4" or "commodore vic-20")
                return "diskette";

            if (tag is "pico-8" or "flash" or "adobe flash")
                return "web";

            return "cartridge";
        }

        internal static int? ParseRetroAchievementsGameId(string? providerId)
            => int.TryParse(providerId?.Trim(), System.Globalization.NumberStyles.None,
                System.Globalization.CultureInfo.InvariantCulture, out var id) && id > 0 ? id : null;

        private static string JsEnc(string? value)
            => JavaScriptEncoder.Default.Encode(value ?? string.Empty);

        private static string SafeNumericString(string? value, string fallback)
            => double.TryParse(value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var parsed)
                ? parsed.ToString(System.Globalization.CultureInfo.InvariantCulture)
                : fallback;

        /// <summary>
        /// Re-serializes a stored JSON object for output inside a script block. The default
        /// encoder escapes &lt; &gt; &amp; and quotes, so "&lt;/script&gt;" cannot close the block.
        /// Anything that is not a JSON object yields <paramref name="fallback"/>.
        /// </summary>
        internal static string SafeJsonObject(string? value, string fallback)
        {
            if (string.IsNullOrWhiteSpace(value)) return fallback;
            try
            {
                using var doc = System.Text.Json.JsonDocument.Parse(value);
                return doc.RootElement.ValueKind == System.Text.Json.JsonValueKind.Object
                    ? System.Text.Json.JsonSerializer.Serialize(doc.RootElement)
                    : fallback;
            }
            catch (System.Text.Json.JsonException)
            {
                return fallback;
            }
        }

        private static string SafeBoolFlag(string? value)
            => string.Equals(value, "1", StringComparison.Ordinal) || string.Equals(value, "true", StringComparison.OrdinalIgnoreCase)
                ? "1"
                : "0";

        internal const string EncryptedN3dsRomMessage =
            "This Nintendo 3DS ROM is encrypted, and the Azahar core can only run decrypted games. " +
            "Replace it with a decrypted dump (.3ds/.cci, e.g. made with GodMode9) to play it.";

        /// <summary>
        /// Azahar shows a black screen, without any error, on encrypted 3DS ROMs. Detect them
        /// before launching so the player can explain what is wrong. For decrypted ROMs whose
        /// header is fixed while serving, a distinct ROM URL is used so that browsers which
        /// cached the unpatched copy (EmulatorJS caches ROMs by URL) download it again.
        /// </summary>
        /// <returns>A user-facing error message, or null when the ROM can be launched.</returns>
        internal string? GetN3dsRomError(string? romPath, ref string romUrl)
        {
            if (string.IsNullOrEmpty(romPath) || !N3dsRomInspector.IsCandidate(romPath) || !System.IO.File.Exists(romPath))
                return null;

            N3dsRomInspection inspection;
            try
            {
                inspection = N3dsRomInspector.Inspect(romPath);
            }
            catch (IOException ex)
            {
                Logger.LogWarning(ex, "[JellyEmu] Could not inspect 3DS ROM header of {Path}", romPath);
                return null;
            }

            switch (inspection.State)
            {
                case N3dsCryptoState.Encrypted:
                    Logger.LogWarning("[JellyEmu] Play: 3DS ROM {Path} is encrypted and cannot run in Azahar", romPath);
                    return EncryptedN3dsRomMessage;
                case N3dsCryptoState.DecryptedMissingFlag:
                    romUrl += (romUrl.Contains('?') ? "&" : "?") + "ncch=nocrypto";
                    return null;
                default:
                    return null;
            }
        }

        internal static string CleanCosmeticFilename(string filename)
        {
            if (string.IsNullOrEmpty(filename)) return string.Empty;

            // Remove characters that break URL routing or JavaScript string literals:
            // ', ", #, ?, &, \
            return filename
                .Replace("'", "")
                .Replace("\"", "")
                .Replace("#", "")
                .Replace("?", "")
                .Replace("&", "")
                .Replace("\\", "");
        }
    }
}