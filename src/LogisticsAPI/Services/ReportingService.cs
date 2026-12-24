using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using Microsoft.EntityFrameworkCore;

namespace LogisticsAPI.Services
{
    public class ReportingService : IReportingService
    {
        private readonly ApplicationDbContext _context;

        public ReportingService(ApplicationDbContext context)
        {
            _context = context;
        }

        public async Task<IEnumerable<LowStockAlert>> GetLowStockAlertsAsync(int threshold)
        {
            return await _context.InventoryItems
                .Include(i => i.Category)
                .Include(i => i.Warehouse)
                .Where(i => i.Quantity <= threshold || i.Quantity <= i.ReorderLevel)
                .OrderBy(i => i.Quantity)
                .Select(i => new LowStockAlert
                {
                    ItemId = i.Id,
                    SKU = i.SKU,
                    Name = i.Name,
                    CurrentQuantity = i.Quantity,
                    ReorderLevel = i.ReorderLevel,
                    CategoryName = i.Category != null ? i.Category.Name : null,
                    WarehouseName = i.Warehouse != null ? i.Warehouse.Name : null
                })
                .ToListAsync();
        }

        public async Task<decimal> CalculateTotalInventoryValueAsync()
        {
            // EF Core 8 cannot translate decimal Sum on SQLite. Stream only the two
            // operands so we keep decimal precision without buffering the inventory.
            if (_context.Database.IsSqlite())
            {
                decimal total = 0;
                var items = _context.InventoryItems.Select(i => new { i.Quantity, i.UnitPrice });
                await foreach (var item in items.AsAsyncEnumerable())
                    total += item.Quantity * item.UnitPrice;
                return total;
            }

            return await _context.InventoryItems
                .SumAsync(i => i.Quantity * i.UnitPrice);
        }
    }
}
