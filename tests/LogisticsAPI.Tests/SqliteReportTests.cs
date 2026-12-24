using System.Data;
using System.Data.Common;
using LogisticsAPI.Data;
using LogisticsAPI.Models;
using LogisticsAPI.Repositories;
using LogisticsAPI.Services;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Moq;
using Xunit;

namespace LogisticsAPI.Tests
{
    // Runs the report queries on real SQLite, the provider used outside Production.
    // Dependency injection builds the services, so these tests compile with or without report caching.
    // Each request gets its own cache, so a stale cached report cannot affect a result.
    public sealed class SqliteReportTests : IDisposable
    {
        private const int TenantA = 101;
        private const int TenantB = 202;
        private const int EmptyTenant = 303;

        private readonly SqliteConnection _connection = new("DataSource=:memory:");
        private readonly ServiceProvider _app;

        public SqliteReportTests()
        {
            _connection.Open();
            _app = BuildApp(options => options.UseSqlite(_connection));
            using var scope = _app.CreateScope();
            scope.ServiceProvider.GetRequiredService<ApplicationDbContext>().Database.EnsureCreated();
        }

        public void Dispose()
        {
            _app.Dispose();
            _connection.Dispose();
        }

        [Fact]
        public async Task TotalValue_WithNoInventory_IsZero()
        {
            Assert.Equal(0m, await TotalValueAsync(EmptyTenant));
        }

        [Fact]
        public async Task TotalValue_WithFractionalPrices_IsExact()
        {
            await AddItemsAsync(TenantA,
                Item("TENTHS", 3, 0.10m),
                Item("CENTS", 7, 0.01m),
                Item("MIXED", 1, 19.99m),
                Item("NONE", 0, 999.99m));

            Assert.Equal(20.36m, await TotalValueAsync(TenantA));
        }

        // The total has 19 significant digits, so summing as double would lose the cents.
        [Fact]
        public async Task TotalValue_WithHighQuantity_KeepsEveryCent()
        {
            await AddItemsAsync(TenantA,
                Item("HIGH", int.MaxValue, 9_999_999.99m),
                Item("CENT", 1, 0.01m));

            Assert.Equal(21_474_836_448_525_163.54m, await TotalValueAsync(TenantA));
        }

        [Fact]
        public async Task TotalValue_CountsOnlyTheRequestingTenant()
        {
            await AddItemsAsync(TenantA, Item("A-1", 3, 0.35m), Item("A-2", 2, 10.05m));
            await AddItemsAsync(TenantB, Item("B-1", 5, 3.33m));

            Assert.Equal(21.15m, await TotalValueAsync(TenantA));
            Assert.Equal(16.65m, await TotalValueAsync(TenantB));
            Assert.Equal(0m, await TotalValueAsync(EmptyTenant));
        }

        [Fact]
        public async Task LowStock_ReturnsOnlyTheRequestingTenantsAlertsInOrder()
        {
            var low = Item("A-LOW", 2, 1m);
            low.Category = new Category { Name = "Parts" };
            low.Warehouse = new Warehouse { Name = "North" };
            var belowReorderLevel = Item("A-REORDER", 15, 1m);
            belowReorderLevel.ReorderLevel = 20;
            await AddItemsAsync(TenantA, Item("A-FULL", 100, 1m), belowReorderLevel, low);
            await AddItemsAsync(TenantB, Item("B-LOW", 1, 1m));

            var alerts = await RequestAsync(_app, TenantA, services =>
                services.GetRequiredService<ReportingService>().GetLowStockAlertsAsync(10));

            Assert.Equal(
                new[] { "A-LOW:2:Parts:North", "A-REORDER:15::" },
                alerts.Select(a => $"{a.SKU}:{a.CurrentQuantity}:{a.CategoryName}:{a.WarehouseName}"));
        }

        [Fact]
        public async Task Valuation_IsExactForTheRequestingTenant()
        {
            var high = Item("A-HIGH", int.MaxValue, 9_999_999.99m);
            high.Category = new Category { Name = "Parts" };
            await AddItemsAsync(TenantA, high, Item("A-NONE", 0, 5m));
            await AddItemsAsync(TenantB, Item("B-1", 5, 3.33m));

            var report = await RequestAsync(_app, TenantA, services =>
                services.GetRequiredService<InventoryService>().GetValuationReportAsync());

            Assert.Equal(2, report.TotalItems);
            Assert.Equal(21_474_836_448_525_163.53m, report.TotalValue);
            Assert.Equal(21_474_836_448_525_163.53m,
                Assert.Single(report.CategoryBreakdown, c => c.CategoryName == "Parts").TotalValue);
        }

        // Guards against fixing SQLite by loading every row on SQL Server too. No server is contacted.
        [Fact]
        public async Task TotalValue_OnSqlServer_IsStillSummedByTheDatabase()
        {
            var server = new FakeSqlServer();
            await using var app = BuildApp(options => options
                .UseSqlServer("Server=127.0.0.1,1;Connect Timeout=1")
                .AddInterceptors(new SkipConnecting(), server));

            var total = await RequestAsync(app, TenantA, services =>
                services.GetRequiredService<ReportingService>().CalculateTotalInventoryValueAsync());

            Assert.Equal(FakeSqlServer.Total, total);
            Assert.Contains("SUM(", Assert.Single(server.Commands));
        }

        private Task<decimal> TotalValueAsync(int tenantId) =>
            RequestAsync(_app, tenantId, services =>
                services.GetRequiredService<ReportingService>().CalculateTotalInventoryValueAsync());

        private Task<int> AddItemsAsync(int tenantId, params InventoryItem[] items) =>
            RequestAsync(_app, tenantId, services =>
            {
                var context = services.GetRequiredService<ApplicationDbContext>();
                context.InventoryItems.AddRange(items);
                return context.SaveChangesAsync();
            });

        private static async Task<T> RequestAsync<T>(
            ServiceProvider app, int tenantId, Func<IServiceProvider, Task<T>> request)
        {
            await using var scope = app.CreateAsyncScope();
            scope.ServiceProvider.GetRequiredService<ApplicationDbContext>().SetTenantId(tenantId);
            return await request(scope.ServiceProvider);
        }

        private static ServiceProvider BuildApp(Action<DbContextOptionsBuilder> database) =>
            new ServiceCollection()
                .AddScoped<IMemoryCache>(_ => new MemoryCache(new MemoryCacheOptions()))
                .AddDbContext<ApplicationDbContext>(database)
                .AddSingleton(new Mock<INotificationService>().Object)
                .AddScoped<IUnitOfWork, UnitOfWork>()
                .AddScoped<InventoryService>()
                .AddScoped<ReportingService>()
                .BuildServiceProvider();

        private static InventoryItem Item(string sku, int quantity, decimal unitPrice) =>
            new() { SKU = sku, Name = "Synthetic item", Quantity = quantity, UnitPrice = unitPrice, ReorderLevel = 0 };

        private sealed class SkipConnecting : DbConnectionInterceptor
        {
            public override ValueTask<InterceptionResult> ConnectionOpeningAsync(
                DbConnection connection, ConnectionEventData eventData, InterceptionResult result,
                CancellationToken cancellationToken = default) => ValueTask.FromResult(InterceptionResult.Suppress());
        }

        // Records each command and answers with a single total.
        private sealed class FakeSqlServer : DbCommandInterceptor
        {
            public const decimal Total = 123.45m;

            public List<string> Commands { get; } = new();

            public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
                DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
                CancellationToken cancellationToken = default)
            {
                Commands.Add(command.CommandText);
                var rows = new DataTable();
                rows.Columns.Add("Total", typeof(decimal));
                rows.Rows.Add(Total);
                return ValueTask.FromResult(
                    InterceptionResult<DbDataReader>.SuppressWithResult(rows.CreateDataReader()));
            }
        }
    }
}
