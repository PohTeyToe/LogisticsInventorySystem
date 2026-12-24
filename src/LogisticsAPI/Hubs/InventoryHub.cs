using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace LogisticsAPI.Hubs
{
    [Authorize]
    public class InventoryHub : Hub
    {
        private readonly ILogger<InventoryHub> _logger;

        public InventoryHub(ILogger<InventoryHub> logger)
        {
            _logger = logger;
        }

        /// <summary>
        /// The group of the user's tenant, from the same signed claim that TenantMiddleware uses for data.
        /// Null without a valid claim. There is no default tenant here: such a user gets no live updates.
        /// </summary>
        internal static string? TenantGroup(ClaimsPrincipal? user) =>
            int.TryParse(user?.FindFirst("tenant_id")?.Value, out var tenantId) ? $"tenant:{tenantId}" : null;

        public override async Task OnConnectedAsync()
        {
            _logger.LogInformation("Client connected: {ConnectionId}", Context.ConnectionId);

            // A reconnect is a new connection, so it joins again. SignalR removes closed connections from their groups.
            var group = TenantGroup(Context.User);
            if (group != null)
                await Groups.AddToGroupAsync(Context.ConnectionId, group);
            else
                _logger.LogWarning("Client {ConnectionId} has no valid tenant claim and gets no live updates", Context.ConnectionId);

            await base.OnConnectedAsync();
        }

        public override async Task OnDisconnectedAsync(Exception? exception)
        {
            _logger.LogInformation("Client disconnected: {ConnectionId}", Context.ConnectionId);
            await base.OnDisconnectedAsync(exception);
        }
    }
}
