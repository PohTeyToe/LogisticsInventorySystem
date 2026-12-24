using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using LogisticsAPI.Repositories;
using LogisticsAPI.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Moq;
using Xunit;

namespace LogisticsAPI.Tests
{
    // Every request gets its own scope over one shared memory cache, as in the running app.
    // Uses the InMemory provider because EF Core 8 cannot sum decimals on SQLite.
    public sealed class ReportFreshnessTests : IDisposable
    {
        private const int TenantA = 101;
        private const int TenantB = 202;
        private const int EmptyTenant = 303;

        private readonly ServiceProvider _app;

        public ReportFreshnessTests()
        {
            var database = Guid.NewGuid().ToString();
            _app = new ServiceCollection()
                .AddMemoryCache()
                .AddDbContext<ApplicationDbContext>(options => options
                    .UseInMemoryDatabase(database)
                    .ConfigureWarnings(w => w.Ignore(InMemoryEventId.TransactionIgnoredWarning)))
                .AddSingleton(new Mock<INotificationService>().Object)
                .AddScoped<IUnitOfWork>(s => new UnitOfWork(s.GetRequiredService<ApplicationDbContext>()))
                .AddScoped<InventoryService>()
                .AddScoped<ReportingService>()
                .BuildServiceProvider();
        }

        public void Dispose() => _app.Dispose();

        [Fact]
        public async Task TenantSwitch_ReturnsOnlyThatTenantsReports()
        {
            await AddItemsAsync(TenantA, Item("A-LOW", 2, 10m), Item("A-FULL", 100, 1m));
            await AddItemsAsync(TenantB, Item("B-LOW", 5, 3m));

            Assert.Equal(new Reports("A-LOW:2", 120m), await ReadAsync(TenantA));
            Assert.Equal(new Reports("B-LOW:5", 15m), await ReadAsync(TenantB));
            Assert.Equal(new Reports("", 0m), await ReadAsync(EmptyTenant));
            Assert.Equal(new Reports("A-LOW:2", 120m), await ReadAsync(TenantA));
        }

        [Fact]
        public async Task Edit_RefreshesEveryThresholdImmediately()
        {
            var id = await AddItemsAsync(TenantA, Item("EDIT", 100, 2m));
            foreach (var threshold in new[] { 0, 10, 50 })
                Assert.Equal(new Reports("", 200m), await ReadAsync(TenantA, threshold));

            await EditQuantityAsync(TenantA, id, 10);
            Assert.Equal(new Reports("", 20m), await ReadAsync(TenantA, 0));
            Assert.Equal(new Reports("EDIT:10", 20m), await ReadAsync(TenantA, 10));
            Assert.Equal(new Reports("EDIT:10", 20m), await ReadAsync(TenantA, 50));

            await EditQuantityAsync(TenantA, id, 0);
            foreach (var threshold in new[] { 0, 10, 50 })
                Assert.Equal(new Reports("EDIT:0", 0m), await ReadAsync(TenantA, threshold));
        }

        [Fact]
        public async Task CreateThenDelete_RefreshesReportsAndReturnsToZero()
        {
            Assert.Equal(new Reports("", 0m), await ReadAsync(TenantA));

            var id = await RequestAsync(TenantA, async services =>
                (await services.GetRequiredService<InventoryService>().CreateItemAsync(new CreateInventoryItemRequest
                {
                    SKU = "NEW",
                    Name = "Synthetic item",
                    Quantity = 4,
                    UnitPrice = 2.50m,
                    ReorderLevel = 0
                })).Id);
            Assert.Equal(new Reports("NEW:4", 10m), await ReadAsync(TenantA));

            Assert.True(await RequestAsync(TenantA, services =>
                services.GetRequiredService<InventoryService>().DeleteItemAsync(id)));
            Assert.Equal(new Reports("", 0m), await ReadAsync(TenantA));
        }

        [Fact]
        public async Task StockMovements_RefreshReportsImmediately()
        {
            var id = await AddItemsAsync(TenantA, Item("MOVE", 100, 2m));
            Assert.Equal(new Reports("", 200m), await ReadAsync(TenantA));

            await MoveAsync(TenantA, id, "OUT", 95);
            Assert.Equal(new Reports("MOVE:5", 10m), await ReadAsync(TenantA));

            await MoveAsync(TenantA, id, "IN", 95);
            Assert.Equal(new Reports("", 200m), await ReadAsync(TenantA));
        }

        // Stands in for imports: rows saved in bulk without going through InventoryService.
        [Fact]
        public async Task BulkSave_AfterAZeroReport_IsVisibleImmediately()
        {
            Assert.Equal(new Reports("", 0m), await ReadAsync(TenantA));

            await AddItemsAsync(TenantA, Item("BULK-1", 1, 4m), Item("BULK-2", 3, 5m));

            Assert.Equal(new Reports("BULK-1:1,BULK-2:3", 19m), await ReadAsync(TenantA));
        }

        private sealed record Reports(string LowStock, decimal TotalValue);

        private Task<Reports> ReadAsync(int tenantId, int threshold = 10) =>
            RequestAsync(tenantId, async services =>
            {
                var reporting = services.GetRequiredService<ReportingService>();
                var alerts = await reporting.GetLowStockAlertsAsync(threshold);
                var total = await reporting.CalculateTotalInventoryValueAsync();
                return new Reports(string.Join(",", alerts.Select(a => $"{a.SKU}:{a.CurrentQuantity}")), total);
            });

        private Task<int> AddItemsAsync(int tenantId, params InventoryItem[] items) =>
            RequestAsync(tenantId, async services =>
            {
                var context = services.GetRequiredService<ApplicationDbContext>();
                context.InventoryItems.AddRange(items);
                await context.SaveChangesAsync();
                return items[0].Id;
            });

        private Task EditQuantityAsync(int tenantId, int itemId, int quantity) =>
            RequestAsync(tenantId, services => services.GetRequiredService<InventoryService>()
                .UpdateItemAsync(itemId, new UpdateInventoryItemRequest { Quantity = quantity }));

        private Task MoveAsync(int tenantId, int itemId, string type, int quantity) =>
            RequestAsync(tenantId, services =>
                new StockMovementService(
                        services.GetRequiredService<ApplicationDbContext>(),
                        services.GetRequiredService<INotificationService>())
                    .RecordMovementAsync(new CreateStockMovementRequest
                    {
                        InventoryItemId = itemId,
                        Type = type,
                        Quantity = quantity
                    }));

        private async Task<T> RequestAsync<T>(int tenantId, Func<IServiceProvider, Task<T>> request)
        {
            await using var scope = _app.CreateAsyncScope();
            scope.ServiceProvider.GetRequiredService<ApplicationDbContext>().SetTenantId(tenantId);
            return await request(scope.ServiceProvider);
        }

        private static InventoryItem Item(string sku, int quantity, decimal unitPrice) =>
            new() { SKU = sku, Name = "Synthetic item", Quantity = quantity, UnitPrice = unitPrice, ReorderLevel = 0 };
    }
}
