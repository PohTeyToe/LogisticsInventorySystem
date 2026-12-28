using System.Security.Cryptography;
using System.Text.Json;
using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using Microsoft.EntityFrameworkCore;

namespace LogisticsAPI.Services
{
    public class PurchaseOrderService : IPurchaseOrderService
    {
        private readonly ApplicationDbContext _context;
        private readonly INotificationService _notificationService;

        public PurchaseOrderService(ApplicationDbContext context, INotificationService notificationService)
        {
            _context = context;
            _notificationService = notificationService;
        }

        public async Task<IEnumerable<PurchaseOrderResponse>> GetAllOrdersAsync(string? status = null)
        {
            var query = _context.PurchaseOrders
                .Include(po => po.Supplier)
                .Include(po => po.Items)
                    .ThenInclude(i => i.InventoryItem)
                .AsQueryable();

            if (!string.IsNullOrWhiteSpace(status) && Enum.TryParse<PurchaseOrderStatus>(status, true, out var parsedStatus))
                query = query.Where(po => po.Status == parsedStatus);

            var orders = await query
                .OrderByDescending(po => po.OrderDate)
                .ToListAsync();

            return orders.Select(MapToResponse);
        }

        public async Task<PurchaseOrderResponse?> GetOrderByIdAsync(int id)
        {
            var order = await FindAsync(id);
            return order != null ? MapToResponse(order) : null;
        }

        public async Task<PurchaseOrderResponse> CreateOrderAsync(CreatePurchaseOrderRequest request)
        {
            var (id, repeated) = await _context.DoOnceAsync(request.RequestId, $"order from supplier {request.SupplierId}, lines {Fingerprint(request.Items)}", () => SaveNewOrderAsync(request));
            var order = await GetOrderByIdAsync(id)
                ?? throw new RefusedException("This order was already placed and has since been deleted.");
            if (!repeated) await _notificationService.NotifyPurchaseOrderUpdatedAsync(order.Id, order.Status.ToString());
            return order;
        }

        private static string Fingerprint(object lines) => Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(lines)))[..16];

        private async Task<int> SaveNewOrderAsync(CreatePurchaseOrderRequest request)
        {
            var supplier = await _context.Suppliers.FindAsync(request.SupplierId);
            if (supplier == null)
                throw new RefusedException("Supplier not found.");

            var order = new PurchaseOrder
            {
                SupplierId = request.SupplierId,
                Status = PurchaseOrderStatus.Pending,
                OrderDate = DateTime.UtcNow
            };

            foreach (var itemRequest in request.Items)
            {
                var inventoryItem = await _context.InventoryItems.FindAsync(itemRequest.InventoryItemId);
                if (inventoryItem == null)
                    throw new RefusedException($"Inventory item with ID {itemRequest.InventoryItemId} not found.");

                order.Items.Add(new PurchaseOrderItem
                {
                    InventoryItemId = itemRequest.InventoryItemId,
                    Quantity = itemRequest.Quantity,
                    UnitPrice = itemRequest.UnitPrice
                });
            }

            order.TotalAmount = order.Items.Sum(i => i.Quantity * i.UnitPrice);

            _context.PurchaseOrders.Add(order);
            await _context.SaveChangesAsync();
            return order.Id;
        }

        public async Task<PurchaseOrderResponse?> UpdateOrderStatusAsync(int id, UpdatePurchaseOrderStatusRequest request)
        {
            var order = await FindAsync(id);
            if (order == null)
                return null;

            var (_, repeated) = await _context.DoOnceAsync(request.RequestId, $"order {id} {request.Status}", () => SaveStatusAsync(order, request));
            if (repeated) return await GetOrderByIdAsync(id);

            await _notificationService.NotifyPurchaseOrderUpdatedAsync(order.Id, order.Status.ToString());

            // If delivered, inventory quantities changed — notify for each item
            if (request.Status == PurchaseOrderStatus.Delivered)
            {
                foreach (var item in order.Items)
                {
                    if (item.InventoryItem != null)
                    {
                        await _notificationService.NotifyInventoryChangedAsync(item.InventoryItemId, "PurchaseOrderDelivered");
                    }
                }
            }

            return MapToResponse(order);
        }

        private Task<PurchaseOrder?> FindAsync(int id) => _context.PurchaseOrders
            .Include(po => po.Supplier)
            .Include(po => po.Items)
                .ThenInclude(i => i.InventoryItem)
            .FirstOrDefaultAsync(po => po.Id == id);

        private async Task<int> SaveStatusAsync(PurchaseOrder order, UpdatePurchaseOrderStatusRequest request)
        {
            var validTransitions = new Dictionary<PurchaseOrderStatus, PurchaseOrderStatus[]>
            {
                [PurchaseOrderStatus.Pending] = new[] { PurchaseOrderStatus.Approved, PurchaseOrderStatus.Cancelled },
                [PurchaseOrderStatus.Approved] = new[] { PurchaseOrderStatus.Shipped, PurchaseOrderStatus.Cancelled },
                [PurchaseOrderStatus.Shipped] = new[] { PurchaseOrderStatus.Delivered, PurchaseOrderStatus.Cancelled },
                [PurchaseOrderStatus.Delivered] = Array.Empty<PurchaseOrderStatus>(),
                [PurchaseOrderStatus.Cancelled] = Array.Empty<PurchaseOrderStatus>()
            };

            if (!validTransitions.ContainsKey(order.Status) ||
                !validTransitions[order.Status].Contains(request.Status))
            {
                throw new RefusedException($"Cannot transition from '{order.Status}' to '{request.Status}'.");
            }

            order.Status = request.Status;

            // A delivery adds its items to stock, each with a movement
            if (request.Status == PurchaseOrderStatus.Delivered)
            {
                order.DeliveredDate = DateTime.UtcNow;
                foreach (var item in order.Items)
                {
                    if (item.InventoryItem != null)
                    {
                        if ((long)item.InventoryItem.Quantity + item.Quantity > int.MaxValue)
                            throw new RefusedException("Delivery exceeds the maximum stock quantity.");
                        item.InventoryItem.Quantity += item.Quantity;
                        item.InventoryItem.UpdatedAt = order.DeliveredDate.Value;
                        _context.StockMovements.Add(new StockMovement
                        {
                            InventoryItemId = item.InventoryItemId,
                            Type = "IN",
                            Quantity = item.Quantity,
                            Reason = ReceivedReason(order.Id),
                            Timestamp = order.DeliveredDate.Value
                        });
                    }
                }
            }

            await _context.SaveChangesAsync();
            return order.Id;
        }

        internal static string ReceivedReason(int orderId) => $"PO-{orderId:D4} received";

        public async Task<bool> DeleteOrderAsync(int id)
        {
            var order = await _context.PurchaseOrders.FindAsync(id);
            if (order == null)
                return false;

            if (order.Status == PurchaseOrderStatus.Delivered)
                throw new RefusedException("Cannot delete a delivered order.");

            _context.PurchaseOrders.Remove(order);
            await _context.SaveChangesAsync();
            return true;
        }

        private static PurchaseOrderResponse MapToResponse(PurchaseOrder order)
        {
            return new PurchaseOrderResponse
            {
                Id = order.Id,
                SupplierName = order.Supplier?.Name ?? "Unknown",
                OrderDate = order.OrderDate,
                Status = order.Status,
                TotalAmount = order.TotalAmount,
                Items = order.Items.Select(i => new PurchaseOrderItemResponse
                {
                    Id = i.Id,
                    ItemName = i.InventoryItem?.Name ?? "Unknown",
                    ItemSKU = i.InventoryItem?.SKU ?? "Unknown",
                    Quantity = i.Quantity,
                    UnitPrice = i.UnitPrice
                }).ToList()
            };
        }
    }
}
