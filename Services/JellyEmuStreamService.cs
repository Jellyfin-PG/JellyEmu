using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Logging;

namespace JellyEmu.Services
{
    public class StreamuAppSummary
    {
        [JsonPropertyName("id")]
        public string Id { get; set; } = string.Empty;

        [JsonPropertyName("name")]
        public string Name { get; set; } = string.Empty;
    }

    public class StreamuHostInfo
    {
        [JsonPropertyName("hostId")]
        public string HostId { get; set; } = string.Empty;

        [JsonPropertyName("name")]
        public string Name { get; set; } = string.Empty;

        [JsonPropertyName("os")]
        public string Os { get; set; } = string.Empty;

        [JsonPropertyName("arch")]
        public string Arch { get; set; } = string.Empty;

        [JsonPropertyName("maxInstances")]
        public int MaxInstances { get; set; }

        [JsonPropertyName("activeInstances")]
        public int ActiveInstances { get; set; }

        [JsonPropertyName("encoders")]
        public List<string> Encoders { get; set; } = new();

        [JsonPropertyName("apps")]
        public List<StreamuAppSummary> Apps { get; set; } = new();

        [JsonPropertyName("lastHeartbeatUtc")]
        public DateTime LastHeartbeatUtc { get; set; } = DateTime.UtcNow;
    }

    /// <summary>
    /// Manages connected Streamu native streaming host daemons and relays WebRTC signaling
    /// between browser clients and isolated host instances.
    /// </summary>
    public class JellyEmuStreamService
    {
        private readonly ILogger<JellyEmuStreamService> _logger;
        private readonly ConcurrentDictionary<string, HostConnection> _hosts = new();
        private readonly ConcurrentDictionary<string, InstanceRouting> _instances = new();
        private readonly ConcurrentDictionary<string, WebSocket> _clientSockets = new();

        private sealed class HostConnection
        {
            public required WebSocket Socket { get; init; }
            public required SemaphoreSlim SendLock { get; init; }
            public StreamuHostInfo Info { get; set; } = new();
        }

        private sealed record InstanceRouting(string InstanceId, string HostId, string AppId, string UserId, string ItemId, string ClientTicket);

        public JellyEmuStreamService(ILogger<JellyEmuStreamService> logger)
        {
            _logger = logger;
        }

        public IReadOnlyList<StreamuHostInfo> GetConnectedHosts()
        {
            return _hosts.Values
                .Where(h => h.Socket.State == WebSocketState.Open && !string.IsNullOrEmpty(h.Info.HostId))
                .Select(h => h.Info)
                .OrderBy(h => h.Name, StringComparer.OrdinalIgnoreCase)
                .ToList();
        }

        public bool ValidateClientTicket(string instanceId, string? ticket)
        {
            if (string.IsNullOrWhiteSpace(ticket)) return false;
            if (_instances.TryGetValue(instanceId, out var routing))
            {
                return System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(
                    Encoding.UTF8.GetBytes(ticket.Trim()),
                    Encoding.UTF8.GetBytes(routing.ClientTicket));
            }
            return false;
        }

        public bool TryGetInstanceOwner(string instanceId, out string userId)
        {
            if (_instances.TryGetValue(instanceId, out var routing))
            {
                userId = routing.UserId;
                return true;
            }
            userId = string.Empty;
            return false;
        }

        public async Task HandleHostWebSocketAsync(WebSocket ws, CancellationToken ct)
        {
            string? registeredHostId = null;
            var sendLock = new SemaphoreSlim(1, 1);

            try
            {
                while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
                {
                    var json = await ReceiveTextMessageAsync(ws, ct).ConfigureAwait(false);
                    if (json == null) break;

                    using var doc = JsonDocument.Parse(json);
                    var root = doc.RootElement;
                    var type = root.TryGetProperty("type", out var tProp) ? tProp.GetString() : null;

                    switch (type)
                    {
                        case "register":
                        {
                            var hostId = root.GetProperty("host_id").GetString() ?? Guid.NewGuid().ToString("N");
                            if (!string.IsNullOrEmpty(registeredHostId) && !string.Equals(registeredHostId, hostId, StringComparison.Ordinal))
                                break;
                            var info = new StreamuHostInfo
                            {
                                HostId = hostId,
                                Name = root.TryGetProperty("name", out var n) ? n.GetString() ?? hostId : hostId,
                                Os = root.TryGetProperty("os", out var o) ? o.GetString() ?? "" : "",
                                Arch = root.TryGetProperty("arch", out var a) ? a.GetString() ?? "" : "",
                                MaxInstances = root.TryGetProperty("max_instances", out var m) ? m.GetInt32() : 1,
                                ActiveInstances = root.TryGetProperty("active_instances", out var act) ? act.GetInt32() : 0,
                                Encoders = root.TryGetProperty("encoders", out var enc) && enc.ValueKind == JsonValueKind.Array
                                    ? enc.EnumerateArray().Select(e => e.GetString() ?? "").Where(s => !string.IsNullOrEmpty(s)).ToList()
                                    : new List<string>(),
                                Apps = root.TryGetProperty("apps", out var apps) && apps.ValueKind == JsonValueKind.Array
                                    ? apps.EnumerateArray().Select(ap => new StreamuAppSummary
                                    {
                                        Id = ap.TryGetProperty("id", out var aid) ? aid.GetString() ?? "" : "",
                                        Name = ap.TryGetProperty("name", out var aname) ? aname.GetString() ?? "" : ""
                                    }).Where(ap => !string.IsNullOrEmpty(ap.Id)).ToList()
                                    : new List<StreamuAppSummary>(),
                                LastHeartbeatUtc = DateTime.UtcNow
                            };

                            registeredHostId = hostId;
                            _hosts[hostId] = new HostConnection { Socket = ws, SendLock = sendLock, Info = info };
                            _logger.LogInformation("[JellyEmu Streamu] Host registered: {Name} ({HostId}, {Os}/{Arch}, max {Max})",
                                info.Name, hostId, info.Os, info.Arch, info.MaxInstances);

                            await SendJsonAsync(ws, sendLock, new
                            {
                                type = "registered",
                                accepted = true,
                                message = "Connected to JellyEmu"
                            }, ct).ConfigureAwait(false);
                            break;
                        }

                        case "heartbeat":
                        {
                            if (string.IsNullOrEmpty(registeredHostId)) break;
                            var hostId = root.TryGetProperty("host_id", out var h) ? h.GetString() : registeredHostId;
                            if (string.Equals(hostId, registeredHostId, StringComparison.Ordinal) && _hosts.TryGetValue(registeredHostId, out var conn))
                            {
                                conn.Info.ActiveInstances = root.TryGetProperty("active_instances", out var act)
                                    ? act.GetInt32()
                                    : conn.Info.ActiveInstances;
                                conn.Info.LastHeartbeatUtc = DateTime.UtcNow;
                            }
                            break;
                        }

                        case "instance_started":
                        case "instance_stopped":
                        case "web_rtc_answer":
                        case "web_rtc_ice_candidate":
                        case "error":
                        {
                            var instanceId = root.TryGetProperty("instance_id", out var iid) && iid.ValueKind == JsonValueKind.String
                                ? iid.GetString()
                                : null;

                            if (type == "instance_stopped" && !string.IsNullOrEmpty(instanceId))
                            {
                                _instances.TryRemove(instanceId, out _);
                            }

                            if (!string.IsNullOrEmpty(instanceId) && _clientSockets.TryGetValue(instanceId, out var clientWs) && clientWs.State == WebSocketState.Open)
                            {
                                var bytes = Encoding.UTF8.GetBytes(json);
                                await clientWs.SendAsync(bytes, WebSocketMessageType.Text, true, ct).ConfigureAwait(false);
                            }
                            break;
                        }
                    }
                }
            }
            catch (OperationCanceledException) { }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "[JellyEmu Streamu] Host WebSocket closed with error ({HostId})", registeredHostId);
            }
            finally
            {
                if (!string.IsNullOrEmpty(registeredHostId))
                {
                    _hosts.TryRemove(registeredHostId, out _);
                    foreach (var kv in _instances.Where(kv => kv.Value.HostId == registeredHostId).ToList())
                    {
                        _instances.TryRemove(kv.Key, out _);
                    }
                    _logger.LogInformation("[JellyEmu Streamu] Host disconnected: {HostId}", registeredHostId);
                }
                sendLock.Dispose();
            }
        }

        public async Task HandleClientWebSocketAsync(string instanceId, WebSocket ws, CancellationToken ct)
        {
            _clientSockets[instanceId] = ws;
            try
            {
                while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
                {
                    var json = await ReceiveTextMessageAsync(ws, ct).ConfigureAwait(false);
                    if (json == null) break;

                    if (_instances.TryGetValue(instanceId, out var routing) && _hosts.TryGetValue(routing.HostId, out var host))
                    {
                        await SendRawJsonAsync(host.Socket, host.SendLock, json, ct).ConfigureAwait(false);
                    }
                }
            }
            catch (OperationCanceledException) { }
            catch (Exception ex)
            {
                _logger.LogDebug(ex, "[JellyEmu Streamu] Client WebSocket closed ({InstanceId})", instanceId);
            }
            finally
            {
                _clientSockets.TryRemove(instanceId, out _);
                await StopInstanceAsync(instanceId, "client_disconnected", CancellationToken.None).ConfigureAwait(false);
            }
        }

        public async Task<(bool Ok, string? InstanceId, string? HostId, string? WsTicket, IReadOnlyList<string>? IceServers, string? Error)> LaunchInstanceAsync(
            string userId,
            string itemId,
            string appId,
            string executable,
            IReadOnlyList<string> args,
            string workingDir,
            string? preferredHostId,
            CancellationToken ct)
        {
            HostConnection? target = null;
            if (!string.IsNullOrWhiteSpace(preferredHostId) && _hosts.TryGetValue(preferredHostId, out var exact) && exact.Socket.State == WebSocketState.Open)
            {
                target = exact;
            }
            else if (!string.IsNullOrWhiteSpace(executable))
            {
                target = _hosts.Values
                    .Where(h => h.Socket.State == WebSocketState.Open && h.Info.ActiveInstances < h.Info.MaxInstances)
                    .OrderBy(h => h.Info.ActiveInstances)
                    .FirstOrDefault();
            }
            else
            {
                target = _hosts.Values
                    .Where(h => h.Socket.State == WebSocketState.Open
                                && h.Info.ActiveInstances < h.Info.MaxInstances
                                && h.Info.Apps.Any(a => a.Id.Equals(appId, StringComparison.OrdinalIgnoreCase)))
                    .OrderBy(h => h.Info.ActiveInstances)
                    .FirstOrDefault();
            }

            if (target == null)
                return (false, null, null, null, null, "No Streamu host with available capacity.");

            var instanceId = Guid.NewGuid().ToString("N");
            var clientTicket = Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(24));
            _instances[instanceId] = new InstanceRouting(instanceId, target.Info.HostId, appId, userId, itemId, clientTicket);

            var rawIce = Plugin.Instance?.Configuration.StreamuIceServers ?? "stun:stun.l.google.com:19302";
            var iceServers = rawIce
                .Split(new[] { '\r', '\n', ',' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .ToList();

            await SendJsonAsync(target.Socket, target.SendLock, new
            {
                type = "launch_instance",
                instance_id = instanceId,
                app_id = appId,
                user_id = userId,
                item_id = itemId,
                executable,
                args,
                working_dir = workingDir,
                ice_servers = iceServers
            }, ct).ConfigureAwait(false);

            return (true, instanceId, target.Info.HostId, clientTicket, iceServers, null);
        }

        public async Task<bool> StopInstanceAsync(string instanceId, string reason, CancellationToken ct)
        {
            if (!_instances.TryRemove(instanceId, out var routing))
                return false;

            if (_hosts.TryGetValue(routing.HostId, out var host) && host.Socket.State == WebSocketState.Open)
            {
                await SendJsonAsync(host.Socket, host.SendLock, new
                {
                    type = "stop_instance",
                    instance_id = instanceId,
                    reason
                }, ct).ConfigureAwait(false);
                return true;
            }

            return false;
        }

        private static async Task<string?> ReceiveTextMessageAsync(WebSocket ws, CancellationToken ct)
        {
            var buffer = new byte[16 * 1024];
            using var ms = new MemoryStream();
            while (true)
            {
                var result = await ws.ReceiveAsync(buffer, ct).ConfigureAwait(false);
                if (result.MessageType == WebSocketMessageType.Close) return null;
                ms.Write(buffer, 0, result.Count);
                if (result.EndOfMessage) break;
            }
            return Encoding.UTF8.GetString(ms.ToArray());
        }

        private static async Task SendJsonAsync(WebSocket ws, SemaphoreSlim sendLock, object payload, CancellationToken ct)
        {
            var json = JsonSerializer.Serialize(payload);
            await SendRawJsonAsync(ws, sendLock, json, ct).ConfigureAwait(false);
        }

        private static async Task SendRawJsonAsync(WebSocket ws, SemaphoreSlim sendLock, string json, CancellationToken ct)
        {
            var bytes = Encoding.UTF8.GetBytes(json);
            await sendLock.WaitAsync(ct).ConfigureAwait(false);
            try
            {
                if (ws.State == WebSocketState.Open)
                    await ws.SendAsync(bytes, WebSocketMessageType.Text, true, ct).ConfigureAwait(false);
            }
            finally
            {
                sendLock.Release();
            }
        }
    }
}
