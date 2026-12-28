using System.Net;
using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using Microsoft.EntityFrameworkCore;

namespace LogisticsAPI.Services
{
    public class StockMovementService : IStockMovementService
    {
        private readonly ApplicationDbContext _context;
        private readonly INotificationService _notificationService;
        private readonly ILogger<StockMovementService>? _logger;

        public StockMovementService(ApplicationDbContext context, INotificationService notificationService,
            ILogger<StockMovementService>? logger = null)
        {
            _context = context;
            _notificationService = notificationService;
            _logger = logger;
        }

        public async Task<IEnumerable<StockMovementResponse>> GetMovementsAsync(
            int? itemId = null, string? type = null, int limit = 50)
        {
            var query = _context.StockMovements
                .Include(m => m.InventoryItem)
                .AsQueryable();

            if (itemId.HasValue)
                query = query.Where(m => m.InventoryItemId == itemId.Value);

            if (!string.IsNullOrWhiteSpace(type))
                query = query.Where(m => m.Type == type.ToUpper());

            return await query
                .OrderByDescending(m => m.Timestamp)
                .Take(limit)
                .Select(m => new StockMovementResponse
                {
                    Id = m.Id,
                    ItemName = m.InventoryItem != null ? m.InventoryItem.Name : "Unknown",
                    ItemSKU = m.InventoryItem != null ? m.InventoryItem.SKU : "Unknown",
                    Type = m.Type,
                    Quantity = m.Quantity,
                    Reason = m.Reason,
                    Timestamp = m.Timestamp,
                    MovementReasonCode = m.MovementReasonCode
                })
                .ToListAsync();
        }

        public async Task<StockMovementResponse> RecordMovementAsync(CreateStockMovementRequest request)
        {
            var (id, repeated) = await _context.DoOnceAsync(request.RequestId, $"{request.Type} {request.Quantity} of item {request.InventoryItemId}", async () =>
            {
                var item = await _context.InventoryItems.FindAsync(request.InventoryItemId);
                if (item == null)
                    throw new RefusedException("Inventory item not found.");

                if (request.ExpectedStock is { } expected && item.Quantity != expected)
                    throw new RefusedException($"The stock has changed to {item.Quantity} meanwhile, so nothing was saved.");

                // Validate sufficient stock for OUT movements
                if (request.Type == "OUT" && item.Quantity < request.Quantity)
                    throw new RefusedException($"Insufficient stock. Available: {item.Quantity}, Requested: {request.Quantity}");

                // Update inventory quantity
                switch (request.Type)
                {
                    case "IN":
                        AddStock(item, request.Quantity);
                        break;
                    case "OUT":
                        item.Quantity -= request.Quantity;
                        break;
                    case "ADJUSTMENT":
                        item.Quantity = request.Quantity;
                        break;
                }
                return await SaveMovementAsync(item, request.Type, request.Quantity, request.Reason, request.MovementReasonCode);
            });
            return await AnswerAsync(id, repeated);
        }

        public async Task<StockMovementResponse?> ReverseMovementAsync(int id, ReverseStockMovementRequest request)
        {
            var movement = await _context.StockMovements.AsNoTracking().FirstOrDefaultAsync(m => m.Id == id);
            if (movement == null)
                return null;

            // A transfer is saved as out and in at the same moment, and has left nothing to put back.
            if (movement.Type != "OUT" || await _context.StockMovements.AnyAsync(m =>
                    m.InventoryItemId == movement.InventoryItemId && m.Timestamp == movement.Timestamp && m.Type == "IN"))
                throw new RefusedException("Only stock that was taken out can be put back.");

            try
            {
                var (reversal, repeated) = await _context.DoOnceAsync(request.RequestId, $"undo of movement {id}", async () =>
                {
                    await RefuseSecondReversalAsync(id);
                    var item = await _context.InventoryItems.FindAsync(movement.InventoryItemId);
                    if (item == null)
                        throw new RefusedException("Inventory item not found.");

                    AddStock(item, movement.Quantity);
                    return await SaveMovementAsync(item, "IN", movement.Quantity, $"Undone: movement {id}", null);
                }, reverses: id);
                return await AnswerAsync(reversal, repeated);
            }
            catch (DbUpdateException)
            {
                await RefuseSecondReversalAsync(id); // Somebody else was faster.
                throw;
            }
        }

        private async Task RefuseSecondReversalAsync(int id)
        {
            if (await _context.RequestRecords.AnyAsync(r => r.ReversesId == id))
                throw new RefusedException("This was already undone.", HttpStatusCode.Conflict);
        }

        private static void AddStock(InventoryItem item, int quantity)
        {
            if ((long)item.Quantity + quantity > int.MaxValue)
                throw new RefusedException("Receipt exceeds the maximum stock quantity.");
            item.Quantity += quantity;
        }

        private async Task<int> SaveMovementAsync(InventoryItem item, string type, int quantity, string? reason, string? code)
        {
            item.UpdatedAt = DateTime.UtcNow;
            var movement = new StockMovement
            {
                InventoryItemId = item.Id,
                Type = type,
                Quantity = quantity,
                Reason = reason,
                MovementReasonCode = code,
                Timestamp = DateTime.UtcNow
            };
            _context.StockMovements.Add(movement);
            await _context.SaveChangesAsync();
            return movement.Id;
        }

        /// <summary>What was saved, now or by the first request with this number. Only the first one is news for the others.</summary>
        private async Task<StockMovementResponse> AnswerAsync(int id, bool repeated)
        {
            var movement = await _context.StockMovements.Include(m => m.InventoryItem).SingleAsync(m => m.Id == id);
            var item = movement.InventoryItem!;

            // A failed notification must not invite a second receipt after the stock has committed.
            try
            {
                if (!repeated)
                {
                    await _notificationService.NotifyStockMovementAsync(movement.Id, item.Name, movement.Type, movement.Quantity);
                    await _notificationService.NotifyInventoryChangedAsync(item.Id, "StockMovement");
                    if (item.Quantity <= item.ReorderLevel)
                    {
                        await _notificationService.NotifyLowStockAsync(
                            item.Id, item.Name, item.SKU, item.Quantity, item.ReorderLevel);
                    }
                }
            }
            catch (Exception ex)
            {
                _logger?.LogWarning(ex, "Movement {MovementId} committed but notification failed.", movement.Id);
            }

            return new StockMovementResponse
            {
                Id = movement.Id,
                ItemName = item.Name,
                ItemSKU = item.SKU,
                Type = movement.Type,
                Quantity = movement.Quantity,
                Reason = movement.Reason,
                Timestamp = movement.Timestamp,
                MovementReasonCode = movement.MovementReasonCode
            };
        }

        public async Task<IEnumerable<StockMovementResponse>> GetItemHistoryAsync(int itemId)
        {
            return await _context.StockMovements
                .Include(m => m.InventoryItem)
                .Where(m => m.InventoryItemId == itemId)
                .OrderByDescending(m => m.Timestamp)
                .Select(m => new StockMovementResponse
                {
                    Id = m.Id,
                    ItemName = m.InventoryItem != null ? m.InventoryItem.Name : "Unknown",
                    ItemSKU = m.InventoryItem != null ? m.InventoryItem.SKU : "Unknown",
                    Type = m.Type,
                    Quantity = m.Quantity,
                    Reason = m.Reason,
                    Timestamp = m.Timestamp,
                    MovementReasonCode = m.MovementReasonCode
                })
                .ToListAsync();
        }

        public async Task<StockTransferResponse> TransferStockAsync(StockTransferRequest request)
        {
            if (request.SourceWarehouseId == request.DestinationWarehouseId)
                throw new RefusedException("Source and destination warehouses must be different.");

            if (request.Quantity <= 0)
                throw new RefusedException("Transfer quantity must be positive.");

            InventoryItem item;
            StockMovement outMovement, inMovement;
            // Keep validation, the move and the audit writes in the same transaction.
            await using (var transaction = await _context.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable))
            {
                var sourceWarehouse = await _context.Warehouses.FindAsync(request.SourceWarehouseId);
                if (sourceWarehouse == null)
                    throw new RefusedException("Source warehouse not found.");

                var destinationWarehouse = await _context.Warehouses.FindAsync(request.DestinationWarehouseId);
                if (destinationWarehouse == null)
                    throw new RefusedException("Destination warehouse not found.");

                item = await _context.InventoryItems.SingleOrDefaultAsync(i => i.Id == request.InventoryItemId)
                    ?? throw new RefusedException("Inventory item not found.");

                if (item.WarehouseId != request.SourceWarehouseId)
                    throw new RefusedException($"Item '{item.Name}' is not located in the source warehouse.");

                if (item.Quantity < request.Quantity)
                    throw new RefusedException($"Insufficient stock. Available: {item.Quantity}, Requested: {request.Quantity}");

                if (item.Quantity != request.Quantity)
                    throw new RefusedException($"An item can only be stored in one warehouse. Transfer the full quantity ({item.Quantity}).");

                var timestamp = DateTime.UtcNow;
                var reason = request.Reason ?? $"Inter-warehouse transfer from {sourceWarehouse.Name} to {destinationWarehouse.Name}";

                // Preserve the complete caller note when a warehouse prefix would exceed the column.
                string TransferReason(string prefix) =>
                    prefix.Length + reason.Length <= 500 ? prefix + reason : reason;

                // OUT movement from source
                outMovement = new StockMovement
                {
                    InventoryItemId = request.InventoryItemId,
                    Type = "OUT",
                    Quantity = request.Quantity,
                    Reason = TransferReason($"Transfer OUT to {destinationWarehouse.Name} - "),
                    Timestamp = timestamp
                };

                // IN movement to destination
                inMovement = new StockMovement
                {
                    InventoryItemId = request.InventoryItemId,
                    Type = "IN",
                    Quantity = request.Quantity,
                    Reason = TransferReason($"Transfer IN from {sourceWarehouse.Name} - "),
                    Timestamp = timestamp
                };

                // A unique SKU has one location. Move the existing row and keep its quantity.
                item.WarehouseId = destinationWarehouse.Id;
                item.WarehouseZone = null;
                item.Location = null;
                item.UpdatedAt = timestamp;

                _context.StockMovements.Add(outMovement);
                _context.StockMovements.Add(inMovement);
                await _context.SaveChangesAsync();

                await transaction.CommitAsync();
            }

            // A delivery failure after commit must not tell the caller to repeat the transfer.
            try
            {
                await _notificationService.NotifyStockMovementAsync(outMovement.Id, item.Name, "OUT", request.Quantity);
                await _notificationService.NotifyStockMovementAsync(inMovement.Id, item.Name, "IN", request.Quantity);
                await _notificationService.NotifyInventoryChangedAsync(item.Id, "Transfer");
                if (item.Quantity <= item.ReorderLevel)
                {
                    await _notificationService.NotifyLowStockAsync(
                        item.Id, item.Name, item.SKU, item.Quantity, item.ReorderLevel);
                }
            }
            catch (Exception ex)
            {
                _logger?.LogWarning(ex, "Transfer of item {ItemId} committed but notification failed.", item.Id);
            }

            return new StockTransferResponse
            {
                OutMovement = new StockMovementResponse
                {
                    Id = outMovement.Id,
                    ItemName = item.Name,
                    ItemSKU = item.SKU,
                    Type = outMovement.Type,
                    Quantity = outMovement.Quantity,
                    Reason = outMovement.Reason,
                    Timestamp = outMovement.Timestamp,
                    MovementReasonCode = outMovement.MovementReasonCode
                },
                InMovement = new StockMovementResponse
                {
                    Id = inMovement.Id,
                    ItemName = item.Name,
                    ItemSKU = item.SKU,
                    Type = inMovement.Type,
                    Quantity = inMovement.Quantity,
                    Reason = inMovement.Reason,
                    Timestamp = inMovement.Timestamp,
                    MovementReasonCode = inMovement.MovementReasonCode
                }
            };
        }
    }
}
