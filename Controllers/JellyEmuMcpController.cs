using System.Net.Mime;
using System.Text.Json;
using System.Text.Json.Serialization;
using JellyEmu.Services;
using JellyEmu.Utilities;
using Jellyfin.Data.Enums;
using LiteDB;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace JellyEmu.Controllers
{
    public class CreateMcpTokenRequest
    {
        [JsonPropertyName("name")]
        public string Name { get; set; } = string.Empty;

        [JsonPropertyName("userId")]
        public string UserId { get; set; } = string.Empty;

        [JsonPropertyName("allowedTiers")]
        public List<string>? AllowedTiers { get; set; }

        [JsonPropertyName("disabledTools")]
        public List<string>? DisabledTools { get; set; }
    }

    public class McpJsonRpcRequest
    {
        [JsonPropertyName("jsonrpc")]
        public string JsonRpc { get; set; } = "2.0";

        [JsonPropertyName("id")]
        public JsonElement? Id { get; set; }

        [JsonPropertyName("method")]
        public string Method { get; set; } = string.Empty;

        [JsonPropertyName("params")]
        public JsonElement? Params { get; set; }
    }

    public sealed class McpToolDefinition
    {
        public string Name { get; init; } = string.Empty;
        public string Tier { get; init; } = McpTiers.Read;
        public string Description { get; init; } = string.Empty;
        public object InputSchema { get; init; } = new { type = "object", properties = new { } };
    }

    /// <summary>
    /// Built-in Model Context Protocol (MCP) Streamable HTTP server and admin token manager.
    /// Disabled by default (PluginConfiguration.EnableMcpServer == false).
    /// </summary>
    [ApiController]
    [Produces(MediaTypeNames.Application.Json)]
    public class JellyEmuMcpController : JellyEmuBaseController
    {
        private readonly JellyEmuMcpService _mcpService;
        private readonly JellyEmuBiosService _biosService;
        private readonly JellyEmuSaveShareService _shareService;
        private readonly JellyEmuInputService _inputService;
        private readonly PlatformResolver _platformResolver;

        private static readonly IReadOnlyList<McpToolDefinition> ToolCatalog = new[]
        {
            new McpToolDefinition
            {
                Name = "get_server_health",
                Tier = McpTiers.Read,
                Description = "Return JellyEmu version, MCP state, installed BIOS count, and which metadata/integration providers are configured (booleans only, never secrets).",
                InputSchema = new { type = "object", properties = new { } }
            },
            new McpToolDefinition
            {
                Name = "list_platforms",
                Tier = McpTiers.Read,
                Description = "List resolved gaming platforms and game counts in the Jellyfin library.",
                InputSchema = new { type = "object", properties = new { } }
            },
            new McpToolDefinition
            {
                Name = "list_games",
                Tier = McpTiers.Read,
                Description = "Search or list ROM/game items in the Jellyfin library with optional platform and title filters.",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Optional case-insensitive title substring." },
                        platform = new { type = "string", description = "Optional platform tag filter (e.g. SNES, N64, Fairchild Channel F)." },
                        limit = new { type = "integer", description = "Max items to return (1-100, default 25)." }
                    }
                }
            },
            new McpToolDefinition
            {
                Name = "get_game_details",
                Tier = McpTiers.Read,
                Description = "Return metadata summary, resolved platform, default/available cores, extension, and provider IDs for a game itemId.",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        itemId = new { type = "string", description = "Jellyfin item ID." }
                    },
                    required = new[] { "itemId" }
                }
            },
            new McpToolDefinition
            {
                Name = "diagnose_game",
                Tier = McpTiers.Read,
                Description = "Diagnose launch issues for a game: resolved platform, selected core, required vs installed/active BIOS status, and 3DS encryption checks.",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        itemId = new { type = "string", description = "Jellyfin item ID." }
                    },
                    required = new[] { "itemId" }
                }
            },
            new McpToolDefinition
            {
                Name = "get_bios_status",
                Tier = McpTiers.Read,
                Description = "Return system firmware validation status across all platforms (missing, verified, mismatched, active). No filesystem paths are returned.",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        platform = new { type = "string", description = "Optional platform filter." }
                    }
                }
            },
            new McpToolDefinition
            {
                Name = "get_user_stats",
                Tier = McpTiers.Read,
                Description = "Return total playtime, games played, and recently played games for the token's scoped user.",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        recentLimit = new { type = "integer", description = "Number of recent games to return (1-20, default 6)." }
                    }
                }
            },
            new McpToolDefinition
            {
                Name = "get_preferences",
                Tier = McpTiers.Read,
                Description = "Return effective global or per-system emulator preferences for the token's scoped user (sensitive credentials are excluded).",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        scope = new { type = "string", description = "Preference scope: 'global' or 'system' (default 'global')." },
                        targetId = new { type = "string", description = "Platform tag when scope is 'system'." }
                    }
                }
            },
            new McpToolDefinition
            {
                Name = "get_top_games",
                Tier = McpTiers.Read,
                Description = "Return the instance-wide most-played games (excluding removed/unnamed items).",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        limit = new { type = "integer", description = "Max games to return (1-25, default 10)." }
                    }
                }
            },
            new McpToolDefinition
            {
                Name = "get_active_sessions",
                Tier = McpTiers.Read,
                Description = "List active JellyEmu Netplay rooms and player counts.",
                InputSchema = new { type = "object", properties = new { } }
            },
            new McpToolDefinition
            {
                Name = "list_saves",
                Tier = McpTiers.Read,
                Description = "List save-state slots (1-5) and SRAM files for the scoped user, optionally filtered by itemId.",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        itemId = new { type = "string", description = "Optional Jellyfin item ID filter." }
                    }
                }
            },
            new McpToolDefinition
            {
                Name = "get_input_mapping",
                Tier = McpTiers.Read,
                Description = "Return the default input button definitions and bindings for a platform or core.",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        platform = new { type = "string", description = "Platform or core name (e.g. SNES, N64, PlayStation)." }
                    },
                    required = new[] { "platform" }
                }
            },
            new McpToolDefinition
            {
                Name = "list_cosmetics",
                Tier = McpTiers.Read,
                Description = "List installed avatar and frame cosmetic IDs from synced packs on the server.",
                InputSchema = new { type = "object", properties = new { } }
            },
            new McpToolDefinition
            {
                Name = "list_marketplace_feeds",
                Tier = McpTiers.Read,
                Description = "List configured marketplace feed URLs and provider count.",
                InputSchema = new { type = "object", properties = new { } }
            },
            // ── T1: user_write ────────────────────────────────────────────────────
            new McpToolDefinition
            {
                Name = "set_preferences",
                Tier = McpTiers.UserWrite,
                Description = "Update global or per-system emulator preferences for the token's scoped user (never modifies credentials).",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        scope = new { type = "string", description = "'global' or 'system'." },
                        targetId = new { type = "string", description = "Platform tag when scope is 'system'." },
                        preferences = new { type = "object", description = "Key-value map of preference strings to set." }
                    },
                    required = new[] { "scope", "preferences" }
                }
            },
            new McpToolDefinition
            {
                Name = "set_profile_cosmetics",
                Tier = McpTiers.UserWrite,
                Description = "Update the scoped user's JellyEmu avatar preset and/or frame ID.",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        avatarPreset = new { type = "string", description = "Avatar preset ID (e.g. 'default')." },
                        avatarBorder = new { type = "string", description = "Frame ID (e.g. 'none')." }
                    }
                }
            },
            new McpToolDefinition
            {
                Name = "create_save_share",
                Tier = McpTiers.UserWrite,
                Description = "Create or return an active shareable link for one of the scoped user's save-state slots.",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        itemId = new { type = "string", description = "Jellyfin item ID." },
                        slot = new { type = "integer", description = "Save slot number (1-5)." }
                    },
                    required = new[] { "itemId", "slot" }
                }
            },
            new McpToolDefinition
            {
                Name = "revoke_save_share",
                Tier = McpTiers.UserWrite,
                Description = "Revoke an active share link for one of the scoped user's save-state slots.",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        itemId = new { type = "string", description = "Jellyfin item ID." },
                        slot = new { type = "integer", description = "Save slot number (1-5)." }
                    },
                    required = new[] { "itemId", "slot" }
                }
            },
            // ── T2: admin ─────────────────────────────────────────────────────────
            new McpToolDefinition
            {
                Name = "set_active_bios",
                Tier = McpTiers.Admin,
                Description = "Enable or disable a verified BIOS file for a system platform tag.",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        platform = new { type = "string", description = "Platform tag (e.g. Fairchild Channel F, PlayStation)." },
                        relativePath = new { type = "string", description = "Relative BIOS filename inside the BIOS directory." },
                        enabled = new { type = "boolean", description = "True to enable, false to disable." }
                    },
                    required = new[] { "platform", "relativePath", "enabled" }
                }
            },
            new McpToolDefinition
            {
                Name = "refresh_bios_scan",
                Tier = McpTiers.Admin,
                Description = "Rescan the BIOS directory and return updated installed/verified counts.",
                InputSchema = new { type = "object", properties = new { } }
            },
            new McpToolDefinition
            {
                Name = "delete_save",
                Tier = McpTiers.Admin,
                Description = "Permanently delete a save-state slot for the scoped user. Requires confirm=true.",
                InputSchema = new
                {
                    type = "object",
                    properties = new
                    {
                        itemId = new { type = "string", description = "Jellyfin item ID." },
                        slot = new { type = "integer", description = "Save slot number (1-5)." },
                        confirm = new { type = "boolean", description = "Must be true to perform deletion." }
                    },
                    required = new[] { "itemId", "slot", "confirm" }
                }
            }
        };

        public JellyEmuMcpController(
            ILibraryManager libraryManager,
            IApplicationPaths appPaths,
            ILogger<JellyEmuMcpController> logger,
            JellyEmuEjsManager ejsManager,
            JellyEmuSessionService sessionService,
            IHttpClientFactory httpClientFactory,
            JellyEmuMcpService mcpService,
            JellyEmuBiosService biosService,
            JellyEmuSaveShareService shareService,
            JellyEmuInputService inputService,
            PlatformResolver platformResolver)
            : base(libraryManager, appPaths, logger, ejsManager, sessionService, httpClientFactory)
        {
            _mcpService = mcpService;
            _biosService = biosService;
            _shareService = shareService;
            _inputService = inputService;
            _platformResolver = platformResolver;
        }

        // ─── Admin Management Endpoints ───────────────────────────────────────────

        [HttpGet("/jellyemu/mcp/tools")]
        [Authorize(Policy = "RequiresElevation")]
        public IActionResult ListCatalogTools()
        {
            return Ok(new
            {
                enabled = Plugin.Instance?.Configuration.EnableMcpServer == true,
                tools = ToolCatalog.Select(t => new { name = t.Name, tier = t.Tier, description = t.Description })
            });
        }

        [HttpGet("/jellyemu/mcp/tokens")]
        [Authorize(Policy = "RequiresElevation")]
        public IActionResult ListTokens()
        {
            return Ok(new
            {
                enabled = Plugin.Instance?.Configuration.EnableMcpServer == true,
                tokens = _mcpService.ListTokens()
            });
        }

        [HttpPost("/jellyemu/mcp/tokens")]
        [Authorize(Policy = "RequiresElevation")]
        public IActionResult CreateToken([FromBody] CreateMcpTokenRequest request)
        {
            if (request == null || string.IsNullOrWhiteSpace(request.Name))
                return BadRequest(new { message = "Token name is required." });

            var userId = request.UserId;
            if (string.IsNullOrWhiteSpace(userId))
            {
                userId = User.Claims.FirstOrDefault(c =>
                    c.Type.Equals("Jellyfin-UserId", StringComparison.OrdinalIgnoreCase) ||
                    c.Type.EndsWith("/nameidentifier", StringComparison.OrdinalIgnoreCase))?.Value ?? string.Empty;
            }

            if (string.IsNullOrWhiteSpace(userId))
                return BadRequest(new { message = "A Jellyfin userId is required for scoping this MCP token." });

            var (summary, plaintext) = _mcpService.CreateToken(
                request.Name,
                userId,
                request.AllowedTiers ?? new List<string> { McpTiers.Read },
                request.DisabledTools);

            Logger.LogInformation(
                "[JellyEmu MCP] Created token '{Name}' ({Id}) scoped to user {UserId} with tiers [{Tiers}]",
                SanitizeForLog(summary.Name),
                summary.Id,
                SanitizeForLog(summary.UserId),
                string.Join(",", summary.AllowedTiers));

            return Ok(new { token = plaintext, summary });
        }

        [HttpDelete("/jellyemu/mcp/tokens/{id}")]
        [Authorize(Policy = "RequiresElevation")]
        public IActionResult RevokeOrDeleteToken(string id, [FromQuery] bool hardDelete = false)
        {
            var ok = hardDelete ? _mcpService.DeleteToken(id) : _mcpService.RevokeToken(id);
            if (!ok) return NotFound();

            Logger.LogInformation("[JellyEmu MCP] {Action} token {Id}", hardDelete ? "Deleted" : "Revoked", SanitizeForLog(id));
            return Ok(new { success = true });
        }

        // ─── MCP JSON-RPC 2.0 Endpoint ────────────────────────────────────────────

        [HttpPost("/jellyemu/mcp")]
        [AllowAnonymous]
        public async Task<IActionResult> HandleMcpRequest([FromBody] McpJsonRpcRequest? rpc)
        {
            if (Plugin.Instance?.Configuration.EnableMcpServer != true)
            {
                return StatusCode(StatusCodes.Status403Forbidden, new
                {
                    error = "JellyEmu MCP server is disabled. An administrator can enable it in JellyEmu Settings."
                });
            }

            var bearer = ExtractBearerToken(Request.Headers.Authorization.FirstOrDefault());
            var token = _mcpService.ValidateToken(bearer);
            if (token == null)
            {
                return Unauthorized(new
                {
                    error = "Invalid, expired, or revoked JellyEmu MCP token."
                });
            }

            if (rpc == null || string.IsNullOrWhiteSpace(rpc.Method))
            {
                return Ok(JsonRpcError(rpc?.Id, -32600, "Invalid JSON-RPC request."));
            }

            switch (rpc.Method)
            {
                case "initialize":
                    return Ok(JsonRpcResult(rpc.Id, new
                    {
                        protocolVersion = "2024-11-05",
                        capabilities = new { tools = new { listChanged = false } },
                        serverInfo = new { name = "jellyemu-mcp", version = JellyEmuVersion.Value }
                    }));

                case "notifications/initialized":
                    return NoContent();

                case "ping":
                    return Ok(JsonRpcResult(rpc.Id, new { }));

                case "tools/list":
                    var allowed = ToolCatalog
                        .Where(t => JellyEmuMcpService.IsToolAllowed(token, t.Name, t.Tier))
                        .Select(t => new
                        {
                            name = t.Name,
                            description = t.Description,
                            inputSchema = t.InputSchema
                        })
                        .ToList();
                    return Ok(JsonRpcResult(rpc.Id, new { tools = allowed }));

                case "tools/call":
                    return await HandleToolCallAsync(rpc, token).ConfigureAwait(false);

                default:
                    return Ok(JsonRpcError(rpc.Id, -32601, $"Method not found: {rpc.Method}"));
            }
        }

        private async Task<IActionResult> HandleToolCallAsync(McpJsonRpcRequest rpc, McpTokenRecord token)
        {
            string? toolName = null;
            JsonElement args = default;
            if (rpc.Params.HasValue && rpc.Params.Value.ValueKind == JsonValueKind.Object)
            {
                if (rpc.Params.Value.TryGetProperty("name", out var nEl) && nEl.ValueKind == JsonValueKind.String)
                    toolName = nEl.GetString();
                if (rpc.Params.Value.TryGetProperty("arguments", out var aEl) && aEl.ValueKind == JsonValueKind.Object)
                    args = aEl;
            }

            var toolDef = ToolCatalog.FirstOrDefault(t => string.Equals(t.Name, toolName, StringComparison.OrdinalIgnoreCase));
            if (toolDef == null)
            {
                return Ok(JsonRpcError(rpc.Id, -32602, $"Unknown tool: {toolName}"));
            }

            if (!JellyEmuMcpService.IsToolAllowed(token, toolDef.Name, toolDef.Tier))
            {
                Logger.LogWarning(
                    "[JellyEmu MCP] Denied tool '{Tool}' for token '{Token}' ({UserId})",
                    toolDef.Name,
                    SanitizeForLog(token.Name),
                    SanitizeForLog(token.UserId));
                return Ok(JsonRpcError(rpc.Id, -32003, $"Tool '{toolDef.Name}' is not permitted for this token."));
            }

            try
            {
                var payload = toolDef.Name switch
                {
                    "get_server_health" => BuildServerHealth(),
                    "list_platforms" => BuildPlatformList(),
                    "list_games" => BuildGamesList(args),
                    "get_game_details" => BuildGameDetails(args),
                    "diagnose_game" => BuildDiagnoseGame(args),
                    "get_bios_status" => BuildBiosStatus(args),
                    "get_user_stats" => BuildUserStats(token.UserId, args),
                    "get_top_games" => BuildTopGames(args),
                    "get_active_sessions" => BuildActiveSessions(),
                    "list_saves" => BuildSavesList(token.UserId, args),
                    "get_preferences" => await BuildPreferencesAsync(token.UserId, args).ConfigureAwait(false),
                    "get_input_mapping" => BuildInputMapping(args),
                    "list_cosmetics" => BuildCosmeticsList(),
                    "list_marketplace_feeds" => BuildMarketplaceFeeds(),
                    "set_preferences" => await SetPreferencesAsync(token.UserId, args).ConfigureAwait(false),
                    "set_profile_cosmetics" => await SetProfileCosmeticsAsync(token.UserId, args).ConfigureAwait(false),
                    "create_save_share" => CreateSaveShare(token.UserId, args),
                    "revoke_save_share" => RevokeSaveShare(token.UserId, args),
                    "set_active_bios" => SetActiveBios(args),
                    "refresh_bios_scan" => RefreshBiosScan(),
                    "delete_save" => DeleteSave(token.UserId, args),
                    _ => new { error = "Tool not implemented." }
                };

                if (toolDef.Tier != McpTiers.Read)
                {
                    Logger.LogInformation(
                        "[JellyEmu MCP] Executed {Tier} tool '{Tool}' for token '{Token}' ({UserId})",
                        toolDef.Tier,
                        toolDef.Name,
                        SanitizeForLog(token.Name),
                        SanitizeForLog(token.UserId));
                }

                var jsonText = System.Text.Json.JsonSerializer.Serialize(payload, new JsonSerializerOptions { WriteIndented = true });
                return Ok(JsonRpcResult(rpc.Id, new
                {
                    content = new[] { new { type = "text", text = jsonText } },
                    isError = false
                }));
            }
            catch (Exception ex)
            {
                Logger.LogWarning(ex, "[JellyEmu MCP] Tool '{Tool}' failed.", toolDef.Name);
                return Ok(JsonRpcResult(rpc.Id, new
                {
                    content = new[] { new { type = "text", text = ex.Message } },
                    isError = true
                }));
            }
        }

        // ─── T0 Read-Only Tool Implementations ────────────────────────────────────

        private object BuildServerHealth()
        {
            var cfg = Plugin.Instance?.Configuration;
            var installedBios = _biosService.ListInstalledBios();

            return new
            {
                version = JellyEmuVersion.Value,
                mcpEnabled = cfg?.EnableMcpServer == true,
                publicShowcaseEnabled = cfg?.EnablePublicShowcase ?? true,
                biosInstalledCount = installedBios.Count,
                biosVerifiedCount = installedBios.Count(b => b.Status == "Verified"),
                providers = new
                {
                    igdbConfigured = !string.IsNullOrWhiteSpace(cfg?.IgdbClientId) && !string.IsNullOrWhiteSpace(cfg?.IgdbClientSecret),
                    rawgConfigured = !string.IsNullOrWhiteSpace(cfg?.RawgApiKey),
                    steamGridDbConfigured = !string.IsNullOrWhiteSpace(cfg?.SteamGridDbApiKey),
                    theGamesDbConfigured = !string.IsNullOrWhiteSpace(cfg?.TheGamesDbApiKey),
                    rommEnabled = cfg?.RommEnabled == true && !string.IsNullOrWhiteSpace(cfg?.RommInstanceUrl),
                    screenScraperConfigured = !string.IsNullOrWhiteSpace(cfg?.ScreenScraperDevId) && !string.IsNullOrWhiteSpace(cfg?.ScreenScraperDevPassword),
                }
            };
        }

        private List<BaseItem> QueryAllRomItems()
        {
            var items = LibraryManager.GetItemList(new InternalItemsQuery
            {
                IncludeItemTypes = new[] { BaseItemKind.Book },
                Recursive = true
            });
            return items.Where(i => i != null && !string.IsNullOrWhiteSpace(i.Name) && RomExtensions.IsRomPath(i.Path)).ToList();
        }

        private object BuildPlatformList()
        {
            var roms = QueryAllRomItems();
            var counts = roms
                .GroupBy(i => _platformResolver.Resolve(i.Path), StringComparer.OrdinalIgnoreCase)
                .OrderByDescending(g => g.Count())
                .Select(g => new
                {
                    platform = g.Key,
                    gameCount = g.Count(),
                    supported = PlatformResolver.IsEjsSupported(g.Key),
                    defaultCore = CoreMap.TryGetValue(g.Key, out var c) ? c : null
                })
                .ToList();

            return new { totalGames = roms.Count, platforms = counts };
        }

        private object BuildGamesList(JsonElement args)
        {
            var query = ReadStr(args, "query");
            var platform = ReadStr(args, "platform");
            var limit = Math.Clamp(ReadInt(args, "limit") ?? 25, 1, 100);

            var roms = QueryAllRomItems().AsEnumerable();
            if (!string.IsNullOrWhiteSpace(query))
            {
                roms = roms.Where(i => i.Name.Contains(query, StringComparison.OrdinalIgnoreCase));
            }
            if (!string.IsNullOrWhiteSpace(platform))
            {
                roms = roms.Where(i => string.Equals(_platformResolver.Resolve(i.Path), platform, StringComparison.OrdinalIgnoreCase));
            }

            var list = roms
                .OrderBy(i => i.Name, StringComparer.OrdinalIgnoreCase)
                .Take(limit)
                .Select(i =>
                {
                    var p = _platformResolver.Resolve(i.Path);
                    return new
                    {
                        itemId = i.Id.ToString("N"),
                        name = i.Name,
                        platform = p,
                        year = i.ProductionYear,
                        extension = Path.GetExtension(i.Path ?? string.Empty).ToLowerInvariant(),
                        providerIds = i.ProviderIds
                    };
                })
                .ToList();

            return new { count = list.Count, games = list };
        }

        private object BuildGameDetails(JsonElement args)
        {
            var item = ResolveBookItem(ReadStr(args, "itemId"));
            if (item == null) return new { error = "Game not found." };

            var platform = _platformResolver.Resolve(item.Path);
            var availableCores = GetAvailableCoresForItem(item).Select(c => new { id = c.Id, name = c.Name, needsThreads = c.NeedsThreads }).ToList();
            var defaultCore = CoreMap.TryGetValue(platform, out var pc) ? pc : availableCores.FirstOrDefault()?.id;

            return new
            {
                itemId = item.Id.ToString("N"),
                name = item.Name,
                platform,
                supported = PlatformResolver.IsEjsSupported(platform),
                extension = Path.GetExtension(item.Path ?? string.Empty).ToLowerInvariant(),
                defaultCore,
                availableCores,
                year = item.ProductionYear,
                overview = item.Overview,
                genres = item.Genres,
                providerIds = item.ProviderIds
            };
        }

        private object BuildDiagnoseGame(JsonElement args)
        {
            var item = ResolveBookItem(ReadStr(args, "itemId"));
            if (item == null) return new { error = "Game not found." };

            var platform = _platformResolver.Resolve(item.Path);
            var ext = Path.GetExtension(item.Path ?? string.Empty).ToLowerInvariant();
            var defaultCore = CoreMap.TryGetValue(platform, out var pc) ? pc : null;
            var warnings = new List<string>();

            if (platform == "Unknown")
            {
                warnings.Add($"Could not determine platform from folder or extension '{ext}'. Move ROM into a recognized system folder to avoid falling back to PSX.");
            }
            if (!PlatformResolver.IsEjsSupported(platform) && platform != "Unknown")
            {
                warnings.Add($"Platform '{platform}' is currently marked as library-only (not playable in browser).");
            }

            if (ext is ".3ds" or ".cci" or ".cia" && !string.IsNullOrEmpty(item.Path) && System.IO.File.Exists(item.Path))
            {
                try
                {
                    var inspection = N3dsRomInspector.Inspect(item.Path);
                    if (inspection.State == N3dsCryptoState.Encrypted)
                    {
                        warnings.Add("3DS ROM appears encrypted; Azahar requires decrypted dumps.");
                    }
                    else if (inspection.State == N3dsCryptoState.DecryptedMissingFlag)
                    {
                        warnings.Add("3DS ROM is decrypted but missing its NoCrypto header flag (JellyEmu patches this automatically while serving).");
                    }
                }
                catch { }
            }

            var resolvedBios = _biosService.ResolveBiosRelativePaths(platform, defaultCore ?? string.Empty)
                .Select(Path.GetFileName)
                .ToList();

            var biosEntries = LibretroSystemDatabase.Instance.Entries
                .Where(e => string.Equals(e.PlatformTag, platform, StringComparison.OrdinalIgnoreCase) ||
                            string.Equals(e.RawSystem, platform, StringComparison.OrdinalIgnoreCase))
                .GroupBy(e => e.FileNameOnly, StringComparer.OrdinalIgnoreCase)
                .Select(g => g.First())
                .ToList();

            var installed = _biosService.ListInstalledBios();
            var allBiosStatus = biosEntries.Select(req =>
            {
                var exact = installed.FirstOrDefault(i => string.Equals(i.FileName, req.FileNameOnly, StringComparison.OrdinalIgnoreCase));
                var byHash = exact == null
                    ? installed.FirstOrDefault(i => !string.IsNullOrEmpty(req.Md5) && string.Equals(i.Md5, req.Md5, StringComparison.OrdinalIgnoreCase))
                    : null;
                var match = exact ?? byHash;

                if (exact == null && byHash != null)
                {
                    warnings.Add($"BIOS '{byHash.FileName}' matches '{req.FileNameOnly}' by hash, but some cores strictly require the exact filename '{req.FileNameOnly}'.");
                }

                return new
                {
                    expectedFileName = req.FileNameOnly,
                    found = match != null,
                    matchedFileName = match?.FileName,
                    status = match?.Status ?? "Missing",
                    isActive = match?.IsActive ?? false
                };
            }).ToList();

            var isLargeBiosSet = allBiosStatus.Count > 10;
            var biosStatus = isLargeBiosSet
                ? allBiosStatus.Where(b => b.found || b.isActive).ToList()
                : allBiosStatus;

            object? expectedBiosSummary = isLargeBiosSet
                ? new
                {
                    totalKnown = allBiosStatus.Count,
                    foundCount = allBiosStatus.Count(b => b.found),
                    missingCount = allBiosStatus.Count(b => !b.found),
                    note = "Large multi-system BIOS catalog trimmed to found/active entries only. Use get_bios_status to inspect the full list."
                }
                : null;

            return new
            {
                itemId = item.Id.ToString("N"),
                name = item.Name,
                platform,
                extension = ext,
                defaultCore,
                resolvedBiosFiles = resolvedBios,
                expectedBios = biosStatus,
                expectedBiosSummary,
                hasRetroAchievementsId = item.ProviderIds.ContainsKey("RetroAchievements"),
                warnings
            };
        }

        private object BuildBiosStatus(JsonElement args)
        {
            var platformFilter = ReadStr(args, "platform");
            var installed = _biosService.ListInstalledBios();

            var groups = LibretroSystemDatabase.Instance.Entries
                .GroupBy(e => !string.IsNullOrWhiteSpace(e.PlatformTag) ? e.PlatformTag : e.RawSystem)
                .Where(g => string.IsNullOrWhiteSpace(platformFilter) || g.Key.Contains(platformFilter, StringComparison.OrdinalIgnoreCase))
                .OrderBy(g => g.Key)
                .Select(g =>
                {
                    var files = g.GroupBy(f => f.FileNameOnly, StringComparer.OrdinalIgnoreCase).Select(fg =>
                    {
                        var f = fg.First();
                        var match = installed.FirstOrDefault(i => string.Equals(i.FileName, f.FileNameOnly, StringComparison.OrdinalIgnoreCase))
                                 ?? installed.FirstOrDefault(i => !string.IsNullOrEmpty(f.Md5) && string.Equals(i.Md5, f.Md5, StringComparison.OrdinalIgnoreCase));
                        return new
                        {
                            expectedFileName = f.FileNameOnly,
                            found = match != null,
                            matchedFileName = match?.FileName,
                            status = match?.Status ?? "Missing",
                            isActive = match?.IsActive ?? false
                        };
                    }).ToList();

                    return new
                    {
                        system = g.Key,
                        foundCount = files.Count(x => x.found),
                        totalCount = files.Count,
                        files
                    };
                })
                .ToList();

            return new { installedCount = installed.Count, systems = groups };
        }

        private object BuildUserStats(string userId, JsonElement args)
        {
            var recentLimit = Math.Clamp(ReadInt(args, "recentLimit") ?? 6, 1, 20);
            EnsureDatabaseCreated();

            List<PlaytimeEntry> entries;
            lock (PlaytimeDbLock)
            {
                using var db = new LiteDatabase(GetPlaytimeConnectionString());
                var col = db.GetCollection<PlaytimeEntry>("Playtime");
                entries = col.Find(x => x.UserId == userId).ToList();
            }

            long totalSeconds = 0;
            var resolvedGames = new List<(string itemId, string name, string platform, long seconds, DateTime? lastPlayedUtc)>();
            foreach (var e in entries)
            {
                if (!Guid.TryParse(e.ItemId, out var g)) continue;
                var item = LibraryManager.GetItemById(g);
                if (item == null || string.IsNullOrWhiteSpace(item.Name)) continue;
                totalSeconds += e.Seconds;
                resolvedGames.Add((e.ItemId, item.Name, _platformResolver.Resolve(item.Path), e.Seconds, e.LastPlayedUtc));
            }

            var recent = resolvedGames
                .Where(g => g.lastPlayedUtc.HasValue)
                .OrderByDescending(g => g.lastPlayedUtc)
                .Take(recentLimit)
                .Select(g => new { g.itemId, g.name, g.platform, seconds = g.seconds, lastPlayedUtc = g.lastPlayedUtc })
                .ToList();

            return new
            {
                totalSeconds,
                gamesPlayed = resolvedGames.Count,
                recentlyPlayed = recent
            };
        }

        private async Task<object> BuildPreferencesAsync(string userId, JsonElement args)
        {
            var scope = ReadStr(args, "scope") ?? "global";
            if (!string.Equals(scope, "global", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(scope, "system", StringComparison.OrdinalIgnoreCase))
            {
                return new { error = "Only 'global' and 'system' scopes are exposed via MCP (credentials are never returned)." };
            }

            var targetId = ReadStr(args, "targetId") ?? string.Empty;
            var prefs = await PreferenceService.GetScopedPreferencesAsync(userId, scope, targetId).ConfigureAwait(false);
            var safePrefs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var redactedKeys = new List<string>();
            foreach (var kvp in prefs)
            {
                if (IsSensitivePreferenceKey(kvp.Key))
                {
                    redactedKeys.Add(kvp.Key);
                }
                else
                {
                    safePrefs[kvp.Key] = kvp.Value;
                }
            }
            return new { scope, targetId, preferences = safePrefs, redactedKeys };
        }

        private object BuildTopGames(JsonElement args)
        {
            var limit = Math.Clamp(ReadInt(args, "limit") ?? 10, 1, 25);
            EnsureDatabaseCreated();

            List<PlaytimeEntry> allEntries;
            lock (PlaytimeDbLock)
            {
                using var db = new LiteDatabase(GetPlaytimeConnectionString());
                var col = db.GetCollection<PlaytimeEntry>("Playtime");
                allEntries = col.FindAll().ToList();
            }

            var top = allEntries
                .GroupBy(e => e.ItemId, StringComparer.OrdinalIgnoreCase)
                .Select(g => new { itemId = g.Key, seconds = g.Sum(x => x.Seconds) })
                .OrderByDescending(x => x.seconds)
                .Select(x =>
                {
                    if (!Guid.TryParse(x.itemId, out var g)) return null;
                    var item = LibraryManager.GetItemById(g);
                    if (item == null || string.IsNullOrWhiteSpace(item.Name)) return null;
                    return new
                    {
                        x.itemId,
                        name = item.Name,
                        platform = _platformResolver.Resolve(item.Path),
                        x.seconds
                    };
                })
                .Where(x => x != null)
                .Take(limit)
                .ToList();

            return new { count = top.Count, games = top };
        }

        private object BuildActiveSessions()
        {
            var netplay = HttpContext?.RequestServices?.GetService(typeof(JellyEmuNetplayService)) as JellyEmuNetplayService;
            if (netplay == null)
            {
                return new { activeRooms = Array.Empty<object>() };
            }

            var rooms = netplay.GetRoomList(null, null)
                .Select(kvp => new
                {
                    roomId = kvp.Key,
                    name = kvp.Value.room_name,
                    gameId = kvp.Value.gameId,
                    playerCount = kvp.Value.current,
                    maxPlayers = kvp.Value.max
                })
                .ToList();

            return new { activeRooms = rooms };
        }

        private object BuildSavesList(string userId, JsonElement args)
        {
            if (!IsValidId(userId)) return new { error = "Invalid userId." };
            var itemFilter = ReadStr(args, "itemId");
            var userRoot = Path.Combine(AppPaths.DataPath, "jellyemu-saves", userId);
            if (!Directory.Exists(userRoot))
            {
                return new { saveStates = Array.Empty<object>(), sramFiles = Array.Empty<object>() };
            }

            var states = new List<object>();
            for (int slot = 1; slot <= 5; slot++)
            {
                var slotDir = Path.Combine(userRoot, $"slot{slot}");
                if (!Directory.Exists(slotDir)) continue;
                foreach (var file in Directory.GetFiles(slotDir, "*.state"))
                {
                    var id = Path.GetFileNameWithoutExtension(file);
                    if (!string.IsNullOrWhiteSpace(itemFilter) && !string.Equals(id, itemFilter, StringComparison.OrdinalIgnoreCase))
                        continue;
                    var fi = new FileInfo(file);
                    var item = ResolveBookItem(id);
                    states.Add(new { itemId = id, name = item?.Name, slot, sizeBytes = fi.Length, updatedAt = fi.LastWriteTimeUtc });
                }
            }

            var sramDir = Path.Combine(userRoot, "sram");
            var srams = new List<object>();
            if (Directory.Exists(sramDir))
            {
                foreach (var file in Directory.GetFiles(sramDir))
                {
                    var id = Path.GetFileNameWithoutExtension(file);
                    if (!string.IsNullOrWhiteSpace(itemFilter) && !string.Equals(id, itemFilter, StringComparison.OrdinalIgnoreCase))
                        continue;
                    var fi = new FileInfo(file);
                    var item = ResolveBookItem(id);
                    srams.Add(new { itemId = id, name = item?.Name, sizeBytes = fi.Length, updatedAt = fi.LastWriteTimeUtc });
                }
            }

            return new { saveStates = states, sramFiles = srams };
        }

        private object BuildInputMapping(JsonElement args)
        {
            var platform = ReadStr(args, "platform");
            if (string.IsNullOrWhiteSpace(platform)) return new { error = "platform is required." };
            var scheme = _inputService.GetScheme(platform);
            return new { platform = JellyEmuInputService.ResolveSchemeKey(platform), scheme };
        }

        private object BuildCosmeticsList()
        {
            var root = Path.Combine(AppPaths.DataPath, "jellyemu-cosmetics");
            var avatars = new List<string>();
            var frames = new List<string>();
            if (Directory.Exists(root))
            {
                foreach (var dir in Directory.GetDirectories(root))
                {
                    var aDir = Path.Combine(dir, "avatars");
                    var fDir = Path.Combine(dir, "frames");
                    if (Directory.Exists(aDir))
                        avatars.AddRange(Directory.GetFiles(aDir, "*.svg").Select(Path.GetFileNameWithoutExtension).Where(s => !string.IsNullOrEmpty(s))!);
                    if (Directory.Exists(fDir))
                        frames.AddRange(Directory.GetFiles(fDir, "*.svg").Select(Path.GetFileNameWithoutExtension).Where(s => !string.IsNullOrEmpty(s))!);
                }
            }

            return new
            {
                avatars = avatars.Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(x => x).ToList(),
                frames = frames.Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(x => x).ToList()
            };
        }

        private object BuildMarketplaceFeeds()
        {
            var cfg = Plugin.Instance?.Configuration;
            return new
            {
                configured = cfg?.MarketplaceConfigured == true,
                feedUrl = cfg?.MarketplaceFeedUrl,
                providerCount = cfg?.MarketplaceProviders?.Count ?? 0,
                providers = cfg?.MarketplaceProviders ?? new List<string>()
            };
        }

        private async Task<object> SetPreferencesAsync(string userId, JsonElement args)
        {
            var scope = ReadStr(args, "scope") ?? string.Empty;
            if (!string.Equals(scope, "global", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(scope, "system", StringComparison.OrdinalIgnoreCase))
            {
                return new { error = "Only 'global' and 'system' scopes can be modified via MCP." };
            }

            if (!args.TryGetProperty("preferences", out var prefsEl) || prefsEl.ValueKind != JsonValueKind.Object)
                return new { error = "preferences object is required." };

            var dict = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
            var blockedKeys = new List<string>();
            foreach (var prop in prefsEl.EnumerateObject())
            {
                if (IsSensitivePreferenceKey(prop.Name))
                {
                    blockedKeys.Add(prop.Name);
                    continue;
                }
                dict[prop.Name] = prop.Value.ValueKind == JsonValueKind.Null ? null : prop.Value.ToString();
            }

            if (dict.Count == 0 && blockedKeys.Count > 0)
            {
                return new { success = false, error = "Sensitive credential keys cannot be modified via MCP.", blockedKeys };
            }

            var targetId = ReadStr(args, "targetId") ?? string.Empty;
            await PreferenceService.SetPreferencesAsync(userId, scope, targetId, dict).ConfigureAwait(false);
            return new { success = true, scope, targetId, updatedKeys = dict.Keys.ToList(), blockedKeys };
        }

        private async Task<object> SetProfileCosmeticsAsync(string userId, JsonElement args)
        {
            var dict = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
            var preset = ReadStr(args, "avatarPreset");
            var border = ReadStr(args, "avatarBorder");
            if (preset != null) dict["avatarPreset"] = preset;
            if (border != null) dict["avatarBorder"] = border;
            if (dict.Count == 0) return new { error = "Provide avatarPreset and/or avatarBorder." };

            await PreferenceService.SetPreferencesAsync(userId, "global", string.Empty, dict).ConfigureAwait(false);
            return new { success = true, updated = dict };
        }

        private object CreateSaveShare(string userId, JsonElement args)
        {
            var itemId = ReadStr(args, "itemId");
            var slot = ReadInt(args, "slot") ?? 0;
            if (!IsValidId(itemId) || slot < 1 || slot > 5)
                return new { error = "Valid itemId and slot (1-5) are required." };

            var item = ResolveBookItem(itemId);
            var record = _shareService.CreateOrGetShare(userId, itemId!, slot, item?.Name, item != null ? _platformResolver.Resolve(item.Path) : null);
            return new { success = true, token = record.Id, slot, itemId };
        }

        private object RevokeSaveShare(string userId, JsonElement args)
        {
            var itemId = ReadStr(args, "itemId");
            var slot = ReadInt(args, "slot") ?? 0;
            if (!IsValidId(itemId) || slot < 1 || slot > 5)
                return new { error = "Valid itemId and slot (1-5) are required." };

            var revoked = _shareService.RevokeShare(userId, itemId!, slot);
            return new { success = revoked };
        }

        private object SetActiveBios(JsonElement args)
        {
            var platform = ReadStr(args, "platform");
            var relPath = ReadStr(args, "relativePath");
            var enabled = args.TryGetProperty("enabled", out var en) && en.ValueKind == JsonValueKind.True;
            if (string.IsNullOrWhiteSpace(platform) || string.IsNullOrWhiteSpace(relPath) || relPath.Contains("..", StringComparison.Ordinal))
                return new { error = "Valid platform, relativePath, and enabled boolean are required." };

            var active = _biosService.SetBiosEnabled(platform, relPath, enabled);
            return new { success = true, platform, activeFiles = active };
        }

        private object RefreshBiosScan()
        {
            var installed = _biosService.ListInstalledBios();
            return new
            {
                success = true,
                installedCount = installed.Count,
                verifiedCount = installed.Count(b => b.Status == "Verified")
            };
        }

        private object DeleteSave(string userId, JsonElement args)
        {
            var itemId = ReadStr(args, "itemId");
            var slot = ReadInt(args, "slot") ?? 0;
            var confirm = args.TryGetProperty("confirm", out var c) && c.ValueKind == JsonValueKind.True;
            if (!confirm) return new { error = "Deletion aborted: confirm must be set to true." };
            if (!IsValidId(userId) || !IsValidId(itemId) || slot < 1 || slot > 5)
                return new { error = "Valid itemId and slot (1-5) are required." };

            var statePath = Path.Combine(AppPaths.DataPath, "jellyemu-saves", userId, $"slot{slot}", $"{itemId}.state");
            if (!System.IO.File.Exists(statePath))
                return new { success = false, error = "Save state not found." };

            System.IO.File.Delete(statePath);
            return new { success = true, itemId, slot };
        }

        // ─── Helpers ──────────────────────────────────────────────────────────────

        private BaseItem? ResolveBookItem(string? itemId)
        {
            if (string.IsNullOrWhiteSpace(itemId) || !Guid.TryParse(itemId, out var guid)) return null;
            return LibraryManager.GetItemById(guid);
        }

        internal static bool IsSensitivePreferenceKey(string? key)
        {
            if (string.IsNullOrWhiteSpace(key)) return false;
            return key.Contains("token", StringComparison.OrdinalIgnoreCase)
                || key.Contains("secret", StringComparison.OrdinalIgnoreCase)
                || key.Contains("password", StringComparison.OrdinalIgnoreCase)
                || key.Contains("apikey", StringComparison.OrdinalIgnoreCase)
                || key.Contains("api_key", StringComparison.OrdinalIgnoreCase)
                || key.Contains("credential", StringComparison.OrdinalIgnoreCase);
        }

        private static string? ExtractBearerToken(string? authHeader)
        {
            if (string.IsNullOrWhiteSpace(authHeader)) return null;
            if (authHeader.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
                return authHeader.Substring(7).Trim();
            return null;
        }

        private static string? ReadStr(JsonElement obj, string prop)
            => obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(prop, out var el) && el.ValueKind == JsonValueKind.String
                ? el.GetString()
                : null;

        private static int? ReadInt(JsonElement obj, string prop)
            => obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(prop, out var el) && el.TryGetInt32(out var val)
                ? val
                : null;

        private static object JsonRpcResult(JsonElement? id, object result) => new
        {
            jsonrpc = "2.0",
            id = id.HasValue ? (object)id.Value : null,
            result
        };

        private static object JsonRpcError(JsonElement? id, int code, string message) => new
        {
            jsonrpc = "2.0",
            id = id.HasValue ? (object)id.Value : null,
            error = new { code, message }
        };
    }
}
