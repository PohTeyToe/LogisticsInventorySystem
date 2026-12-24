using LogisticsAPI.Hubs;
using Microsoft.AspNetCore.SignalR;

namespace LogisticsAPI.Services
{
    public class NotificationService : INotificationService
    {
        private readonly IHubContext<InventoryHub> _hubContext;
        private readonly IHttpContextAccessor _httpContextAccessor;
        private readonly ILogger<NotificationService> _logger;

        public NotificationService(IHubContext<InventoryHub> hubContext, IHttpContextAccessor httpContextAccessor,
            ILogger<NotificationService> logger)
        {
            _hubContext = hubContext;
            _httpContextAccessor = httpContextAccessor;
            _logger = logger;
        }

        public async Task NotifyInventoryChangedAsync(int itemId, string action)
        {
            _logger.LogInformation("Broadcasting InventoryUpdated: ItemId={ItemId}, Action={Action}", itemId, action);
            await SendToTenantAsync("InventoryUpdated", new
            {
                ItemId = itemId,
                Action = action,
                Timestamp = DateTime.UtcNow
            });
        }

        public async Task NotifyStockMovementAsync(int movementId, string itemName, string type, int quantity)
        {
            _logger.LogInformation("Broadcasting StockMovementCreated: MovementId={MovementId}, Item={ItemName}", movementId, itemName);
            await SendToTenantAsync("StockMovementCreated", new
            {
                MovementId = movementId,
                ItemName = itemName,
                Type = type,
                Quantity = quantity,
                Timestamp = DateTime.UtcNow
            });
        }

        public async Task NotifyPurchaseOrderUpdatedAsync(int orderId, string status)
        {
            _logger.LogInformation("Broadcasting PurchaseOrderUpdated: OrderId={OrderId}, Status={Status}", orderId, status);
            await SendToTenantAsync("PurchaseOrderUpdated", new
            {
                OrderId = orderId,
                Status = status,
                Timestamp = DateTime.UtcNow
            });
        }

        public async Task NotifyLowStockAsync(int itemId, string itemName, string sku, int currentQuantity, int reorderLevel)
        {
            _logger.LogInformation("Broadcasting LowStockAlert: ItemId={ItemId}, Item={ItemName}, Qty={Qty}", itemId, itemName, currentQuantity);
            await SendToTenantAsync("LowStockAlert", new
            {
                ItemId = itemId,
                ItemName = itemName,
                SKU = sku,
                CurrentQuantity = currentQuantity,
                ReorderLevel = reorderLevel,
                Timestamp = DateTime.UtcNow
            });
        }

        // Only to the tenant of the signed-in user whose request caused the event. Never to everyone.
        private async Task SendToTenantAsync(string eventName, object payload)
        {
            var group = InventoryHub.TenantGroup(_httpContextAccessor.HttpContext?.User);
            if (group == null)
            {
                _logger.LogWarning("{EventName} was not sent: the request has no valid tenant claim", eventName);
                return;
            }

            await _hubContext.Clients.Group(group).SendAsync(eventName, payload);
        }
    }
}
