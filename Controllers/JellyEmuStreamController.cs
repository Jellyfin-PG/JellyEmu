using System.Net.Mime;
using System.Security.Cryptography;
using System.Text;
using JellyEmu.Services;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace JellyEmu.Controllers
{
    /// <summary>
    /// Control plane and WebRTC signaling relay for Streamu native streaming host daemons.
    /// Routes: /jellyemu/stream/*
    /// </summary>
    [ApiController]
    public class JellyEmuStreamController : JellyEmuBaseController
    {
        private readonly JellyEmuStreamService _streamService;

        public JellyEmuStreamController(
            ILibraryManager libraryManager,
            IApplicationPaths appPaths,
            ILogger<JellyEmuStreamController> logger,
            JellyEmuEjsManager ejsManager,
            JellyEmuSessionService sessionService,
            IHttpClientFactory httpClientFactory,
            JellyEmuStreamService streamService)
            : base(libraryManager, appPaths, logger, ejsManager, sessionService, httpClientFactory)
        {
            _streamService = streamService;
        }

        /// <summary>
        /// Outbound WebSocket endpoint for Streamu host daemons.
        /// Requires Authorization: Bearer &lt;StreamuPairingToken&gt; (or X-Streamu-Token) header; fails closed.
        /// Path: WS /jellyemu/stream/ws
        /// </summary>
        [Route("/jellyemu/stream/ws")]
        [AllowAnonymous]
        public async Task HostWebSocket()
        {
            if (!HttpContext.WebSockets.IsWebSocketRequest)
            {
                Response.StatusCode = StatusCodes.Status400BadRequest;
                return;
            }

            var configuredToken = Plugin.Instance?.Configuration.StreamuPairingToken?.Trim();
            if (string.IsNullOrWhiteSpace(configuredToken))
            {
                Logger.LogWarning("[JellyEmu Streamu] Rejected host connection: StreamuPairingToken is not configured.");
                Response.StatusCode = StatusCodes.Status403Forbidden;
                return;
            }

            var authHeader = Request.Headers["Authorization"].FirstOrDefault();
            var providedToken = authHeader != null && authHeader.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)
                ? authHeader.Substring("Bearer ".Length).Trim()
                : Request.Headers["X-Streamu-Token"].FirstOrDefault()?.Trim();

            if (string.IsNullOrEmpty(providedToken) || !FixedTimeEqualsToken(providedToken, configuredToken))
            {
                Logger.LogWarning("[JellyEmu Streamu] Rejected unauthorized host WebSocket connection from {RemoteIp}",
                    HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown");
                Response.StatusCode = StatusCodes.Status401Unauthorized;
                return;
            }

            using var ws = await HttpContext.WebSockets.AcceptWebSocketAsync().ConfigureAwait(false);
            await _streamService.HandleHostWebSocketAsync(ws, HttpContext.RequestAborted).ConfigureAwait(false);
        }

        private static bool FixedTimeEqualsToken(string provided, string expected)
        {
            var a = SHA256.HashData(Encoding.UTF8.GetBytes(provided));
            var b = SHA256.HashData(Encoding.UTF8.GetBytes(expected));
            return CryptographicOperations.FixedTimeEquals(a, b);
        }

        /// <summary>
        /// Browser client WebSocket signaling relay for an active Streamu instance.
        /// Verifies the authenticated caller owns the instance.
        /// Path: WS /jellyemu/stream/client/ws/{instanceId}
        /// </summary>
        [Route("/jellyemu/stream/client/ws/{instanceId}")]
        [Authorize]
        public async Task ClientWebSocket(string instanceId)
        {
            if (!HttpContext.WebSockets.IsWebSocketRequest)
            {
                Response.StatusCode = StatusCodes.Status400BadRequest;
                return;
            }

            if (!_streamService.TryGetInstanceOwner(instanceId, out var ownerUserId))
            {
                Response.StatusCode = StatusCodes.Status404NotFound;
                return;
            }

            if (!VerifyUser(ownerUserId))
            {
                Response.StatusCode = StatusCodes.Status403Forbidden;
                return;
            }

            using var ws = await HttpContext.WebSockets.AcceptWebSocketAsync().ConfigureAwait(false);
            await _streamService.HandleClientWebSocketAsync(instanceId, ws, HttpContext.RequestAborted).ConfigureAwait(false);
        }

        /// <summary>
        /// Returns Streamu configuration &amp; host readiness status for preflight checks.
        /// Path: GET /jellyemu/stream/status
        /// </summary>
        [HttpGet("/jellyemu/stream/status")]
        [Authorize]
        [Produces(MediaTypeNames.Application.Json)]
        public IActionResult GetStatus()
        {
            var configured = !string.IsNullOrWhiteSpace(Plugin.Instance?.Configuration.StreamuPairingToken);
            var hosts = _streamService.GetConnectedHosts();
            var ready = configured && hosts.Count > 0;
            var message = !configured
                ? "Streamu is not configured. Set a Streamu Pairing Token in Jellyfin Dashboard -> Plugins -> JellyEmu -> Settings -> Streamu."
                : hosts.Count == 0
                    ? "No Streamu host is connected. Start your Streamu Docker sidecar or host daemon and verify it appears as Online in JellyEmu Settings -> Streamu."
                    : $"{hosts.Count} Streamu host(s) online and ready.";

            return Ok(new
            {
                configured,
                connectedHosts = hosts.Count,
                ready,
                message
            });
        }

        /// <summary>
        /// Lists all connected Streamu hosts and their advertised native applications (Admin only).
        /// Path: GET /jellyemu/stream/hosts
        /// </summary>
        [HttpGet("/jellyemu/stream/hosts")]
        [Authorize(Policy = "RequiresElevation")]
        [Produces(MediaTypeNames.Application.Json)]
        public IActionResult GetHosts()
        {
            return Ok(_streamService.GetConnectedHosts());
        }

        public class LaunchStreamRequest
        {
            public string UserId { get; set; } = string.Empty;
            public string ItemId { get; set; } = string.Empty;
            public string AppId { get; set; } = string.Empty;
            public string? HostId { get; set; }
        }

        /// <summary>
        /// Reads the item's .jstream manifest on disk (if present) and requests a Streamu host
        /// to launch an isolated native application instance.
        /// Path: POST /jellyemu/stream/launch
        /// </summary>
        [HttpPost("/jellyemu/stream/launch")]
        [Authorize]
        [Produces(MediaTypeNames.Application.Json)]
        public async Task<IActionResult> Launch([FromBody] LaunchStreamRequest request)
        {
            if (string.IsNullOrWhiteSpace(request.UserId) || !VerifyUser(request.UserId))
                return Forbid();
            if (string.IsNullOrWhiteSpace(request.ItemId) && string.IsNullOrWhiteSpace(request.AppId))
                return BadRequest(new { error = "itemId or appId is required." });

            if (string.IsNullOrWhiteSpace(Plugin.Instance?.Configuration.StreamuPairingToken))
            {
                return StatusCode(StatusCodes.Status503ServiceUnavailable, new
                {
                    error = "Streamu is not configured. Set a Streamu Pairing Token in Dashboard -> Plugins -> JellyEmu -> Settings -> Streamu."
                });
            }

            if (_streamService.GetConnectedHosts().Count == 0)
            {
                return StatusCode(StatusCodes.Status503ServiceUnavailable, new
                {
                    error = "No Streamu host is connected. Start your Streamu Docker sidecar or host daemon and verify it shows Online in JellyEmu Settings -> Streamu."
                });
            }

            var appId = request.AppId;
            var executable = string.Empty;
            var workingDir = string.Empty;
            var args = new List<string>();
            var hostId = request.HostId;

            if (!string.IsNullOrWhiteSpace(request.ItemId))
            {
                var item = LibraryManager.GetItemById(request.ItemId);
                if (item != null && !string.IsNullOrWhiteSpace(item.Path))
                {
                    var manifestPath = item.Path.EndsWith(".jstream", StringComparison.OrdinalIgnoreCase)
                        ? item.Path
                        : (Directory.Exists(item.Path)
                            ? Directory.EnumerateFiles(item.Path, "*.jstream", SearchOption.TopDirectoryOnly).FirstOrDefault()
                            : null);

                    if (!string.IsNullOrEmpty(manifestPath) && System.IO.File.Exists(manifestPath))
                    {
                        var gameRoot = Path.GetFullPath(Path.GetDirectoryName(manifestPath)!);
                        using var doc = System.Text.Json.JsonDocument.Parse(await System.IO.File.ReadAllTextAsync(manifestPath, HttpContext.RequestAborted).ConfigureAwait(false));
                        var root = doc.RootElement;

                        if (string.IsNullOrWhiteSpace(appId))
                        {
                            appId = root.TryGetProperty("appId", out var a) ? a.GetString() ?? item.Id.ToString("N") : item.Id.ToString("N");
                        }
                        if (string.IsNullOrWhiteSpace(hostId) && root.TryGetProperty("hostId", out var h))
                        {
                            hostId = h.GetString();
                        }
                        if (root.TryGetProperty("executable", out var exeProp) && exeProp.ValueKind == System.Text.Json.JsonValueKind.String)
                        {
                            var rawExe = exeProp.GetString() ?? string.Empty;
                            if (!string.IsNullOrWhiteSpace(rawExe))
                            {
                                var resolvedExe = Path.GetFullPath(Path.IsPathRooted(rawExe) ? rawExe : Path.Combine(gameRoot, rawExe));
                                if (!resolvedExe.StartsWith(gameRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) &&
                                    !resolvedExe.Equals(gameRoot, StringComparison.OrdinalIgnoreCase))
                                {
                                    return BadRequest("Manifest executable escapes the game directory.");
                                }
                                executable = resolvedExe;
                            }
                        }
                        if (root.TryGetProperty("workingDir", out var cwdProp) && cwdProp.ValueKind == System.Text.Json.JsonValueKind.String)
                        {
                            var rawCwd = cwdProp.GetString() ?? string.Empty;
                            if (!string.IsNullOrWhiteSpace(rawCwd))
                            {
                                var resolvedCwd = Path.GetFullPath(Path.IsPathRooted(rawCwd) ? rawCwd : Path.Combine(gameRoot, rawCwd));
                                if (!resolvedCwd.StartsWith(gameRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) &&
                                    !resolvedCwd.Equals(gameRoot, StringComparison.OrdinalIgnoreCase))
                                {
                                    return BadRequest("Manifest workingDir escapes the game directory.");
                                }
                                workingDir = resolvedCwd;
                            }
                        }
                        else if (!string.IsNullOrEmpty(executable))
                        {
                            workingDir = Path.GetDirectoryName(executable) ?? gameRoot;
                        }
                        if (root.TryGetProperty("args", out var argsProp) && argsProp.ValueKind == System.Text.Json.JsonValueKind.Array)
                        {
                            foreach (var arg in argsProp.EnumerateArray())
                            {
                                if (arg.ValueKind == System.Text.Json.JsonValueKind.String && arg.GetString() is string s)
                                    args.Add(s);
                            }
                        }
                    }
                }
            }

            if (string.IsNullOrWhiteSpace(appId))
                appId = request.ItemId;

            var (ok, instanceId, resolvedHostId, wsTicket, iceServers, error) = await _streamService
                .LaunchInstanceAsync(request.UserId, request.ItemId, appId, executable, args, workingDir, hostId, HttpContext.RequestAborted)
                .ConfigureAwait(false);

            if (!ok)
                return StatusCode(StatusCodes.Status503ServiceUnavailable, new { error });

            return Ok(new { instanceId, hostId = resolvedHostId, wsTicket, iceServers });
        }

        /// <summary>
        /// Stops a running Streamu instance owned by the caller.
        /// Path: POST /jellyemu/stream/stop/{instanceId}
        /// </summary>
        [HttpPost("/jellyemu/stream/stop/{instanceId}")]
        [Authorize]
        public async Task<IActionResult> Stop(string instanceId)
        {
            if (!_streamService.TryGetInstanceOwner(instanceId, out var ownerUserId))
                return NotFound();
            if (!VerifyUser(ownerUserId))
                return Forbid();

            var stopped = await _streamService
                .StopInstanceAsync(instanceId, "stopped_by_user", HttpContext.RequestAborted)
                .ConfigureAwait(false);

            return Ok(new { stopped });
        }
    }
}
