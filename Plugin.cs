using System;
using System.Collections.Generic;
using JellyEmu.Services;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;
using MediaBrowser.Controller.Plugins;
using Microsoft.Extensions.DependencyInjection;
using MediaBrowser.Controller.Providers;

using System.Xml.Serialization;

namespace JellyEmu
{
    /// <summary>
    /// This is the main entry point for your plugin.
    /// Jellyfin scans the DLL for a class inheriting from BasePlugin.
    /// </summary>
    public class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
    {
        public Plugin(IApplicationPaths applicationPaths, IXmlSerializer xmlSerializer)
            : base(applicationPaths, xmlSerializer)
        {
            Instance = this;
            Crypto = new JellyEmuCryptoService(applicationPaths);
            if (ProtectConfigSecrets(Configuration))
            {
                SaveConfiguration();
            }
        }

        public override string Name => "JellyEmu";

        public override Guid Id => Guid.Parse("9bab105e-9af0-4e25-a87d-876713b60962");

        public static Plugin? Instance { get; private set; }

        public JellyEmuCryptoService Crypto { get; }

        public override void UpdateConfiguration(BasePluginConfiguration configuration)
        {
            if (configuration is PluginConfiguration cfg)
            {
                ProtectConfigSecrets(cfg);
            }
            base.UpdateConfiguration(configuration);
        }

        public static string UnprotectConfigSecret(string? value, string fieldName)
        {
            if (string.IsNullOrEmpty(value)) return string.Empty;
            if (Instance?.Crypto == null) return value;

            try
            {
                return Instance.Crypto.Unprotect(value, $"config:{fieldName}");
            }
            catch (Exception ex) when (ex is System.Security.Cryptography.CryptographicException || ex is FormatException)
            {
                return string.Empty;
            }
        }

        private bool ProtectConfigSecrets(PluginConfiguration cfg)
        {
            bool changed = false;

            string ProtectField(string val, string name)
            {
                if (string.IsNullOrEmpty(val))
                    return val;

                if (JellyEmuCryptoService.IsProtected(val))
                {
                    try
                    {
                        Crypto.Unprotect(val, $"config:{name}");
                        return val;
                    }
                    catch (Exception ex) when (ex is System.Security.Cryptography.CryptographicException || ex is FormatException)
                    {
                        Console.Error.WriteLine($"[JellyEmu] Config secret '{name}' could not be decrypted ({ex.GetType().Name}) and was cleared. Please re-enter it in JellyEmu Settings.");
                        changed = true;
                        return string.Empty;
                    }
                }

                changed = true;
                return Crypto.Protect(val, $"config:{name}");
            }

            cfg.IgdbClientSecret = ProtectField(cfg.IgdbClientSecret, nameof(PluginConfiguration.IgdbClientSecret));
            cfg.RawgApiKey = ProtectField(cfg.RawgApiKey, nameof(PluginConfiguration.RawgApiKey));
            cfg.SteamGridDbApiKey = ProtectField(cfg.SteamGridDbApiKey, nameof(PluginConfiguration.SteamGridDbApiKey));
            cfg.TheGamesDbApiKey = ProtectField(cfg.TheGamesDbApiKey, nameof(PluginConfiguration.TheGamesDbApiKey));
            cfg.RommPassword = ProtectField(cfg.RommPassword, nameof(PluginConfiguration.RommPassword));
            cfg.ScreenScraperDevPassword = ProtectField(cfg.ScreenScraperDevPassword, nameof(PluginConfiguration.ScreenScraperDevPassword));
            cfg.ScreenScraperPassword = ProtectField(cfg.ScreenScraperPassword, nameof(PluginConfiguration.ScreenScraperPassword));
            return changed;
        }

        public IEnumerable<PluginPageInfo> GetPages() => new[]
        {
            new PluginPageInfo
            {
                Name                 = "JellyEmuConfigPage",
                DisplayName          = "JellyEmu",
                EnableInMainMenu     = true,
                MenuIcon             = "sports_esports",
                EmbeddedResourcePath = $"{GetType().Namespace}.Configuration.configPage.html"
            }
        };
    }

    /// <summary>
    /// Stores the plugin's configuration settings.
    /// </summary>
    public class PluginConfiguration : BasePluginConfiguration
    {
        /// <summary>
        /// IGDB / Twitch Client ID. Get yours at https://dev.twitch.tv/console/apps
        /// </summary>
        public string IgdbClientId { get; set; } = string.Empty;

        /// <summary>
        /// IGDB / Twitch Client Secret.
        /// </summary>
        public string IgdbClientSecret { get; set; } = string.Empty;

        /// <summary>
        /// RAWG API Key. Get yours at https://rawg.io/apidocs
        /// </summary>
        public string RawgApiKey { get; set; } = string.Empty;

        /// <summary>
        /// SteamGridDB API Key. Get yours at https://www.steamgriddb.com/profile/api
        /// </summary>
        public string SteamGridDbApiKey { get; set; } = string.Empty;

        /// <summary>
        /// TheGamesDB API Key. Get yours at https://thegamesdb.net/profile.php
        /// </summary>
        public string TheGamesDbApiKey { get; set; } = string.Empty;

        /// <summary>
        /// Comma or newline-separated STUN/TURN server URLs for WebRTC Netplay.
        /// </summary>
        public string NetplayIceServers { get; set; } = "stun:stun.l.google.com:19302\nstun:stun1.l.google.com:19302\nstun:stun2.l.google.com:19302";

        /// <summary>
        /// Pairing token required in the Authorization: Bearer header for Streamu host daemons.
        /// Auto-generated if unset so host endpoints always fail closed.
        /// </summary>
        public string StreamuPairingToken { get; set; } =
            Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(24));

        /// <summary>
        /// Comma or newline-separated STUN/TURN server URLs dedicated to Streamu WebRTC streaming.
        /// </summary>
        public string StreamuIceServers { get; set; } = "stun:stun.l.google.com:19302\nstun:stun1.l.google.com:19302\nstun:stun2.l.google.com:19302";

        /// <summary>
        /// Whether the Romm metadata provider is enabled. Disabled by default.
        /// </summary>
        public bool RommEnabled { get; set; } = false;

        /// <summary>
        /// Base URL of the Romm instance, e.g. https://romm.example.com
        /// </summary>
        public string RommInstanceUrl { get; set; } = string.Empty;

        /// <summary>
        /// Romm username for Basic authentication.
        /// </summary>
        public string RommUsername { get; set; } = string.Empty;

        /// <summary>
        /// Romm password for Basic authentication.
        /// </summary>
        public string RommPassword { get; set; } = string.Empty;

        /// <summary>
        /// Whether to sync save states with Romm. Pull if Romm is newer on load; push on save.
        /// </summary>
        public bool RommSaveSyncEnabled { get; set; } = true;

        /// <summary>
        /// Whether to report session playtime to Romm after each play session ends.
        /// </summary>
        public bool RommPlaytimeReportEnabled { get; set; } = true;

        /// <summary>
        /// Whether to synchronise Romm collections into Jellyfin playlists/collections.
        /// </summary>
        public bool RommCollectionSyncEnabled { get; set; } = true;

        /// <summary>
        /// Whether to push EmulatorJS screenshots to Romm.
        /// </summary>
        public bool RommScreenshotPushEnabled { get; set; } = true;

        /// <summary>
        /// Configured marketplace provider URLs.
        /// </summary>
        public List<string> MarketplaceProviders { get; set; } = new();

        /// <summary>
        /// Whether the marketplace configuration has been customized.
        /// </summary>
        public bool MarketplaceConfigured { get; set; } = false;

        /// <summary>
        /// External feed URL containing scraper provider definitions.
        /// </summary>
        public string MarketplaceFeedUrl { get; set; } = string.Empty;

        /// <summary>
        /// The folder path where downloaded ROMs should be placed.
        /// </summary>
        public string GamesLibraryPath { get; set; } = string.Empty;

        /// <summary>
        /// Folder path where in-game screenshots are saved, e.g. a Jellyfin picture library.
        /// When empty, screenshots download in the browser instead.
        /// </summary>
        public string ScreenshotsFolder { get; set; } = string.Empty;

        /// <summary>
        /// Folder path where recorded gameplay clips are saved, e.g. a Jellyfin video library.
        /// When empty, clips download in the browser instead.
        /// </summary>
        public string ClipsFolder { get; set; } = string.Empty;

        /// <summary>
        /// Whether to use the Loom plugin for UI injection instead of standard file transformation.
        /// </summary>
        public bool UseLoomInjector { get; set; } = false;

        /// <summary>
        /// Whether the "Open in Vantage" button is shown in the UI.
        /// </summary>
        public bool VantageEnabled { get; set; } = true;

        /// <summary>
        /// Whether to exclude platforms without browser/online emulation support from library scans.
        /// </summary>
        public bool ExcludeUnsupportedPlatforms { get; set; } = false;

        /// <summary>
        /// EmulatorJS CDN distribution channel: "stable", "latest", or "nightly".
        /// </summary>
        public string EjsChannel { get; set; } = "stable";

        /// <summary>
        /// Custom folder path where system BIOS files are stored. Defaults to {DataPath}/jellyemu-bios if empty.
        /// </summary>
        public string BiosPath { get; set; } = string.Empty;

        /// <summary>
        /// Filename template for server-side SRAM saves stored under jellyemu-saves/{userId}/{itemId}/.
        /// Supported placeholders: {rom_name}, {game_name}, {item_id}, {user_id}, {platform}, {timestamp}, {date}.
        /// </summary>
        public string SramFilenameTemplate { get; set; } = "{rom_name}";

        /// <summary>
        /// JSON string storing manual BIOS file assignments per system tag or core name.
        /// </summary>
        public string BiosAssignmentsJson { get; set; } = string.Empty;

        /// <summary>
        /// Centralized Cloudflare Worker URL for Community & Issue Board.
        /// </summary>
        public string CommunityWorkerUrl { get; set; } = "https://jellyemu-community.grimmdev.workers.dev";

        /// <summary>
        /// ScreenScraper developer ID (devid).
        /// </summary>
        public string ScreenScraperDevId { get; set; } = string.Empty;

        /// <summary>
        /// ScreenScraper developer password (devpassword).
        /// </summary>
        public string ScreenScraperDevPassword { get; set; } = string.Empty;

        /// <summary>
        /// ScreenScraper software identifier (softname).
        /// </summary>
        public string ScreenScraperSoftName { get; set; } = "JellyEmu";

        /// <summary>
        /// ScreenScraper user login username (ssid).
        /// </summary>
        public string ScreenScraperUser { get; set; } = string.Empty;

        /// <summary>
        /// ScreenScraper user password (sspassword).
        /// </summary>
        public string ScreenScraperPassword { get; set; } = string.Empty;

        /// <summary>
        /// ScreenScraper preferred region for titles and media: "auto", "us", "eu", "jp", or "wor".
        /// </summary>
        public string ScreenScraperRegionPreference { get; set; } = "auto";

        /// <summary>
        /// ScreenScraper preferred language code for synopses: "en", "fr", "de", "es", "it", "ja", "pt".
        /// </summary>
        public string ScreenScraperLanguagePreference { get; set; } = "en";

        /// <summary>
        /// Active BIOS file selections per system tag (legacy single-item view; ignored by serializers).
        /// </summary>
        [XmlIgnore]
        [System.Text.Json.Serialization.JsonIgnore]
        public Dictionary<string, string> ActiveBios
        {
            get => BiosAssignments;
            set => BiosAssignments = value;
        }

        /// <summary>
        /// Active BIOS file lists per system tag (supports multiple active BIOS files per system; ignored by serializers).
        /// </summary>
        [XmlIgnore]
        [System.Text.Json.Serialization.JsonIgnore]
        public Dictionary<string, List<string>> ActiveBiosLists
        {
            get
            {
                var result = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
                if (string.IsNullOrWhiteSpace(BiosAssignmentsJson))
                {
                    return result;
                }
                try
                {
                    using var doc = System.Text.Json.JsonDocument.Parse(BiosAssignmentsJson);
                    if (doc.RootElement.ValueKind != System.Text.Json.JsonValueKind.Object)
                    {
                        return result;
                    }
                    foreach (var prop in doc.RootElement.EnumerateObject())
                    {
                        var list = new List<string>();
                        if (prop.Value.ValueKind == System.Text.Json.JsonValueKind.Array)
                        {
                            foreach (var item in prop.Value.EnumerateArray())
                            {
                                if (item.ValueKind == System.Text.Json.JsonValueKind.String)
                                {
                                    var val = item.GetString()?.Replace('\\', '/');
                                    if (!string.IsNullOrWhiteSpace(val) && !list.Contains(val, StringComparer.OrdinalIgnoreCase))
                                    {
                                        list.Add(val);
                                    }
                                }
                            }
                            result[prop.Name] = list;
                        }
                        else if (prop.Value.ValueKind == System.Text.Json.JsonValueKind.String)
                        {
                            var val = prop.Value.GetString()?.Replace('\\', '/');
                            if (!string.IsNullOrWhiteSpace(val))
                            {
                                list.Add(val);
                                result[prop.Name] = list;
                            }
                        }
                    }
                }
                catch
                {
                    // Return empty map on corrupt JSON
                }
                return result;
            }
            set
            {
                BiosAssignmentsJson = System.Text.Json.JsonSerializer.Serialize(value ?? new(StringComparer.OrdinalIgnoreCase));
            }
        }

        /// <summary>
        /// Manual or active BIOS file assignments per system tag or core name (legacy single-item view; ignored by serializers).
        /// </summary>
        [XmlIgnore]
        [System.Text.Json.Serialization.JsonIgnore]
        public Dictionary<string, string> BiosAssignments
        {
            get
            {
                var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                foreach (var kvp in ActiveBiosLists)
                {
                    if (kvp.Value.Count > 0)
                    {
                        map[kvp.Key] = kvp.Value[0];
                    }
                }
                return map;
            }
            set
            {
                var lists = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
                if (value != null)
                {
                    foreach (var kvp in value)
                    {
                        if (!string.IsNullOrWhiteSpace(kvp.Value))
                        {
                            lists[kvp.Key] = new List<string> { kvp.Value.Replace('\\', '/') };
                        }
                    }
                }
                ActiveBiosLists = lists;
            }
        }
        /// <summary>
        /// Enables or disables the public, unauthenticated showcase embed widget.
        /// </summary>
        public bool EnablePublicShowcase { get; set; } = true;

        /// <summary>
        /// Enables or disables the built-in MCP (Model Context Protocol) server endpoint at /jellyemu/mcp.
        /// Disabled by default for security; admins can toggle it on in JellyEmu Settings.
        /// </summary>
        public bool EnableMcpServer { get; set; } = false;

        /// <summary>
        /// URL to a JellyEmu Cosmetics Pack release zip for startup offline sync.
        /// </summary>
        public string CosmeticsPackUrl { get; set; } = "https://github.com/Jellyfin-PG/JellyEmu-Cosmetics/releases/latest/download/jellyemu-core-pack.zip";
    }
}