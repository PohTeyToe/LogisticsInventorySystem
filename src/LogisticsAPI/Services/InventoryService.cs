using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using LogisticsAPI.Repositories;
using Microsoft.EntityFrameworkCore;

namespace LogisticsAPI.Services
{
    public class InventoryService : IInventoryService
    {
        private readonly IUnitOfWork _unitOfWork;
        private readonly INotificationService _notificationService;
        private readonly ILogger<InventoryService>? _logger;

        public InventoryService(IUnitOfWork unitOfWork, INotificationService notificationService,
            ILogger<InventoryService>? logger = null)
        {
            _unitOfWork = unitOfWork;
            _notificationService = notificationService;
            _logger = logger;
        }

        public async Task<PaginatedResponse<InventoryItemResponse>> GetItemsAsync(
            int page, int pageSize, string? search = null)
        {
            var (items, totalCount) = await _unitOfWork.Inventory.GetPagedAsync(page, pageSize, search);
            return new PaginatedResponse<InventoryItemResponse>
            {
                Items = items.Select(MapToResponse),
                TotalCount = totalCount,
                Page = page,
                PageSize = pageSize
            };
        }

        public async Task<InventoryItemResponse?> GetItemByIdAsync(int id)
        {
            var item = await _unitOfWork.Inventory.GetByIdWithDetailsAsync(id);
            return item != null ? MapToResponse(item) : null;
        }

        public async Task<InventoryItemResponse> CreateItemAsync(CreateInventoryItemRequest request)
        {
            // Check for duplicate SKU
            var sku = request.SKU.TrimEnd();
            var existing = await _unitOfWork.Inventory.GetBySkuAsync(sku);
            if (existing != null)
                throw new RefusedException($"An item with SKU '{sku}' already exists.");

            await RequireCategoryAndWarehouseAsync(request.CategoryId, request.WarehouseId);

            var item = new InventoryItem
            {
                SKU = sku,
                Name = request.Name,
                Description = request.Description,
                Quantity = request.Quantity,
                Location = request.Location,
                UnitPrice = request.UnitPrice,
                CategoryId = request.CategoryId,
                WarehouseId = request.WarehouseId,
                ReorderLevel = request.ReorderLevel,
                LotNumber = request.LotNumber,
                SerialNumber = request.SerialNumber,
                ExpiryDate = request.ExpiryDate,
                UnitOfMeasure = request.UnitOfMeasure ?? "EA",
                WarehouseZone = request.WarehouseZone,
                CurrencyCode = request.CurrencyCode ?? "USD",
                CreatedAt = DateTime.UtcNow,
                UpdatedAt = DateTime.UtcNow
            };

            await _unitOfWork.Inventory.AddAsync(item);
            await _unitOfWork.SaveChangesAsync();

            await _notificationService.NotifyInventoryChangedAsync(item.Id, "Created");
            if (item.Quantity <= item.ReorderLevel)
            {
                await _notificationService.NotifyLowStockAsync(
                    item.Id, item.Name, item.SKU, item.Quantity, item.ReorderLevel);
            }

            return MapToResponse(item);
        }

        public async Task<InventoryItemResponse?> UpdateItemAsync(int id, UpdateInventoryItemRequest request)
        {
            var item = await _unitOfWork.Inventory.GetByIdAsync(id);
            if (item == null) return null;

            // Quantity's concurrency check only sees changes after the read above. This covers those before it.
            if (request.ExpectedQuantity.HasValue && request.ExpectedQuantity != item.Quantity)
                throw new DbUpdateConcurrencyException($"Item {id} has {item.Quantity} in stock, not {request.ExpectedQuantity}.");

            await RequireCategoryAndWarehouseAsync(request.CategoryId, request.WarehouseId);

            if (request.Name != null) item.Name = request.Name;
            if (request.Description != null) item.Description = request.Description;
            if (request.Quantity.HasValue && request.Quantity != item.Quantity)
            {
                item.Quantity = request.Quantity.Value;
                await _unitOfWork.StockMovements.AddAsync(new StockMovement
                {
                    InventoryItemId = item.Id,
                    Type = "ADJUSTMENT",
                    Quantity = item.Quantity,
                    Reason = "Quantity edited on the item"
                });
            }
            if (request.Location != null) item.Location = request.Location;
            if (request.UnitPrice.HasValue) item.UnitPrice = request.UnitPrice.Value;
            if (request.CategoryId.HasValue) item.CategoryId = request.CategoryId.Value;
            if (request.WarehouseId.HasValue) item.WarehouseId = request.WarehouseId.Value;
            if (request.ReorderLevel.HasValue) item.ReorderLevel = request.ReorderLevel.Value;
            if (request.LotNumber != null) item.LotNumber = request.LotNumber;
            if (request.SerialNumber != null) item.SerialNumber = request.SerialNumber;
            if (request.ExpiryDate.HasValue) item.ExpiryDate = request.ExpiryDate.Value;
            if (request.UnitOfMeasure != null) item.UnitOfMeasure = request.UnitOfMeasure;
            if (request.WarehouseZone != null) item.WarehouseZone = request.WarehouseZone;
            if (request.CurrencyCode != null) item.CurrencyCode = request.CurrencyCode;
            item.UpdatedAt = DateTime.UtcNow;

            await _unitOfWork.SaveChangesAsync();

            await _notificationService.NotifyInventoryChangedAsync(item.Id, "Updated");
            if (item.Quantity <= item.ReorderLevel)
            {
                await _notificationService.NotifyLowStockAsync(
                    item.Id, item.Name, item.SKU, item.Quantity, item.ReorderLevel);
            }

            return MapToResponse(item);
        }

        // The database would accept another tenant's records.
        private async Task RequireCategoryAndWarehouseAsync(int? categoryId, int? warehouseId)
        {
            if (categoryId.HasValue && !await _unitOfWork.Categories.ExistsAsync(categoryId.Value))
                throw new RefusedException("Category not found.");
            if (warehouseId.HasValue && !await _unitOfWork.Warehouses.ExistsAsync(warehouseId.Value))
                throw new RefusedException("Warehouse not found.");
        }

        public async Task<bool> DeleteItemAsync(int id)
        {
            var item = await _unitOfWork.Inventory.GetByIdAsync(id);
            if (item == null) return false;

            if (await _unitOfWork.Inventory.HasHistoryAsync(id))
                throw new RefusedException("Cannot delete an item that has stock movements or purchase orders.");

            await _unitOfWork.Inventory.DeleteAsync(item);
            await _unitOfWork.SaveChangesAsync();

            // A failed notification must not report a committed delete as failed.
            try
            {
                await _notificationService.NotifyInventoryChangedAsync(id, "Deleted");
            }
            catch (Exception ex)
            {
                _logger?.LogWarning(ex, "Item {ItemId} was deleted but the notification failed.", id);
            }

            return true;
        }

        public async Task<IEnumerable<InventoryItemResponse>> GetLowStockAlertsAsync(int threshold)
        {
            var items = await _unitOfWork.Inventory.GetLowStockItemsAsync(threshold);
            return items.Select(MapToResponse);
        }

        public async Task<InventoryValuationReport> GetValuationReportAsync()
        {
            var items = await _unitOfWork.Inventory.GetAllWithDetailsAsync();
            var itemList = items.ToList();

            return new InventoryValuationReport
            {
                TotalItems = itemList.Count,
                TotalQuantity = itemList.Sum(i => i.Quantity),
                TotalValue = itemList.Sum(i => i.Quantity * i.UnitPrice),
                CategoryBreakdown = itemList
                    .GroupBy(i => i.Category?.Name ?? "Uncategorized")
                    .Select(g => new CategoryValuation
                    {
                        CategoryName = g.Key,
                        ItemCount = g.Count(),
                        TotalValue = g.Sum(i => i.Quantity * i.UnitPrice)
                    })
                    .ToList(),
                WarehouseBreakdown = itemList
                    .GroupBy(i => i.Warehouse?.Name ?? "Unassigned")
                    .Select(g => new WarehouseValuation
                    {
                        WarehouseName = g.Key,
                        ItemCount = g.Count(),
                        TotalValue = g.Sum(i => i.Quantity * i.UnitPrice)
                    })
                    .ToList()
            };
        }

        private static InventoryItemResponse MapToResponse(InventoryItem item)
        {
            return new InventoryItemResponse
            {
                Id = item.Id,
                SKU = item.SKU,
                Name = item.Name,
                Description = item.Description,
                Quantity = item.Quantity,
                Location = item.Location,
                UnitPrice = item.UnitPrice,
                CategoryName = item.Category?.Name,
                WarehouseName = item.Warehouse?.Name,
                ReorderLevel = item.ReorderLevel,
                TenantId = item.TenantId,
                CreatedAt = item.CreatedAt,
                UpdatedAt = item.UpdatedAt,
                LotNumber = item.LotNumber,
                SerialNumber = item.SerialNumber,
                ExpiryDate = item.ExpiryDate,
                UnitOfMeasure = item.UnitOfMeasure,
                WarehouseZone = item.WarehouseZone,
                CurrencyCode = item.CurrencyCode
            };
        }
    }
}
