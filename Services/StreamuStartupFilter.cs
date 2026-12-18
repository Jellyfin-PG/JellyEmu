using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;

namespace JellyEmu.Services
{
    /// <summary>
    /// Handles Streamu host WebSocket connections (/jellyemu/stream/ws) before Jellyfin's
    /// AuthMiddleware, enforcing fail-closed X-Streamu-Token verification.
    /// </summary>
    public class StreamuStartupFilter : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next)
        {
            return app =>
            {
                app.UseWebSockets(new WebSocketOptions());
                app.Use(async (context, nextMiddleware) =>
                {
                    var pathStr = context.Request.Path.Value ?? string.Empty;
                    if (pathStr.Equals("/jellyemu/stream/ws", StringComparison.OrdinalIgnoreCase))
                    {
                        if (!context.WebSockets.IsWebSocketRequest)
                        {
                            context.Response.StatusCode = StatusCodes.Status400BadRequest;
                            return;
                        }

                        var configuredToken = Plugin.Instance?.Configuration.StreamuPairingToken?.Trim();
                        if (string.IsNullOrWhiteSpace(configuredToken))
                        {
                            context.Response.StatusCode = StatusCodes.Status403Forbidden;
                            return;
                        }

                        var providedToken = context.Request.Headers["X-Streamu-Token"].FirstOrDefault()?.Trim();
                        if (string.IsNullOrEmpty(providedToken) ||
                            !CryptographicOperations.FixedTimeEquals(
                                SHA256.HashData(Encoding.UTF8.GetBytes(providedToken)),
                                SHA256.HashData(Encoding.UTF8.GetBytes(configuredToken))))
                        {
                            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                            return;
                        }

                        var streamService = context.RequestServices.GetRequiredService<JellyEmuStreamService>();
                        using var webSocket = await context.WebSockets.AcceptWebSocketAsync().ConfigureAwait(false);
                        await streamService.HandleHostWebSocketAsync(webSocket, context.RequestAborted).ConfigureAwait(false);
                        return;
                    }

                    const string clientWsPrefix = "/jellyemu/stream/client/ws/";
                    if (pathStr.StartsWith(clientWsPrefix, StringComparison.OrdinalIgnoreCase))
                    {
                        if (!context.WebSockets.IsWebSocketRequest)
                        {
                            context.Response.StatusCode = StatusCodes.Status400BadRequest;
                            return;
                        }

                        var instanceId = pathStr.Substring(clientWsPrefix.Length).Trim('/');
                        var ticket = context.Request.Query["ticket"].FirstOrDefault();
                        var streamService = context.RequestServices.GetRequiredService<JellyEmuStreamService>();
                        if (!streamService.TryGetInstanceOwner(instanceId, out _))
                        {
                            context.Response.StatusCode = StatusCodes.Status404NotFound;
                            return;
                        }
                        if (!streamService.ValidateClientTicket(instanceId, ticket))
                        {
                            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                            return;
                        }

                        using var webSocket = await context.WebSockets.AcceptWebSocketAsync().ConfigureAwait(false);
                        await streamService.HandleClientWebSocketAsync(instanceId, webSocket, context.RequestAborted).ConfigureAwait(false);
                        return;
                    }

                    await nextMiddleware().ConfigureAwait(false);
                });

                next(app);
            };
        }
    }
}
