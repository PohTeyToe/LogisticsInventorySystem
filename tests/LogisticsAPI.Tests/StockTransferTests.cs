using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using LogisticsAPI.Services;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace LogisticsAPI.Tests
{
    // Uses real SQLite because the InMemory provider has no transactions.
    public class StockTransferTests : IDisposable
    {
        private readonly SqliteConnection _connection = new("DataSource=:memory:");
        private readonly Mock<INotificationService> _notifications = new();
        private readonly int _warehouseA;
        private readonly int _warehouseB;
        private readonly int _itemId;

        public StockTransferTests()
        {
            _connection.Open();
            using var context = CreateContext();
            context.Database.EnsureCreated();

            // Prevent the application startup seeder from adding sample inventory.
            context.Categories.Add(new Category { Name = "Test" });
            var a = new Warehouse { Name = "A", Capacity = 1000 };
            var b = new Warehouse { Name = "B", Capacity = 1000 };
            context.Warehouses.AddRange(a, b);
            context.SaveChanges();

            var item = new InventoryItem { SKU = "TRF-001", Name = "Widget", Quantity = 100, WarehouseId = a.Id, Location = "Shelf A", WarehouseZone = "North" };
            context.InventoryItems.Add(item);
            context.SaveChanges();

            (_warehouseA, _warehouseB, _itemId) = (a.Id, b.Id, item.Id);
        }

        public void Dispose() => _connection.Dispose();

        [Fact]
        public async Task Transfer_ApiRejectsPartialThenMovesAllWithMaxLengthReason()
        {
            // Use this test's isolated SQLite database instead of the shared in-memory provider.
            using var factory = new CustomWebAppFactory();
            using var app = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll<DbContextOptions<ApplicationDbContext>>();
                services.AddDbContext<ApplicationDbContext>(options => options.UseSqlite(_connection));
            }));
            using var client = app.CreateClient();
            client.DefaultRequestHeaders.Add("X-Tenant-Id", "1");
            const string url = "/api/StockMovement/transfer";
            var request = new StockTransferRequest
            {
                SourceWarehouseId = _warehouseA,
                DestinationWarehouseId = _warehouseB,
                InventoryItemId = _itemId,
                Quantity = 30,
                Reason = new string('x', 500)
            };

            using var partial = await client.PostAsJsonAsync(url, request);
            Assert.Equal(HttpStatusCode.BadRequest, partial.StatusCode);
            Assert.Contains("full quantity (100)", await partial.Content.ReadAsStringAsync());
            await AssertUntouchedAsync();

            request.Quantity = 100;
            using var full = await client.PostAsJsonAsync(url, request);
            Assert.Equal(HttpStatusCode.OK, full.StatusCode);
            var result = await full.Content.ReadFromJsonAsync<StockTransferResponse>();
            Assert.Equal(100, result!.InMovement.Quantity);
            Assert.Equal(100, result.OutMovement.Quantity);
            Assert.Equal(100, await BalanceAsync(_warehouseB));
            using var db = CreateContext();
            var movements = await db.StockMovements.ToListAsync();
            Assert.Equal(2, movements.Count);
            Assert.All(movements, movement => Assert.Equal(request.Reason, movement.Reason));
        }

        [Fact]
        public async Task Transfer_MovesTheWholeItemAndLogsBothMovements()
        {
            var result = await TransferAsync(100);

            Assert.Equal(("OUT", 100), (result.OutMovement.Type, result.OutMovement.Quantity));
            Assert.Equal(("IN", 100), (result.InMovement.Type, result.InMovement.Quantity));
            Assert.Equal(0, await BalanceAsync(_warehouseA));
            Assert.Equal(100, await BalanceAsync(_warehouseB));
            Assert.Equal(2, await MovementCountAsync());
            using var db = CreateContext();
            var item = await db.InventoryItems.SingleAsync();
            Assert.Equal(_itemId, item.Id);
            Assert.Equal("TRF-001", item.SKU);
            Assert.Null(item.Location);
            Assert.Null(item.WarehouseZone);
        }

        [Theory]
        [InlineData(1)]
        [InlineData(30)]
        [InlineData(99)]
        public async Task Transfer_RefusesASplitWithoutChangingStock(int quantity)
        {
            var error = await Assert.ThrowsAsync<InvalidOperationException>(() => TransferAsync(quantity));
            Assert.Contains("full quantity", error.Message);
            await AssertUntouchedAsync();
            _notifications.VerifyNoOtherCalls();
        }

        [Theory]
        [InlineData(-1)]
        [InlineData(0)]
        [InlineData(101)]
        public async Task Transfer_InvalidQuantityChangesNothing(int quantity)
        {
            await Assert.ThrowsAsync<InvalidOperationException>(() => TransferAsync(quantity));
            await AssertUntouchedAsync();
        }

        [Fact]
        public async Task Transfer_RetryCannotMoveTheItemTwice()
        {
            await TransferAsync(100);
            await Assert.ThrowsAsync<InvalidOperationException>(() => TransferAsync(100));
            Assert.Equal(100, await BalanceAsync(_warehouseB));
            Assert.Equal(2, await MovementCountAsync());
        }

        [Theory]
        [InlineData("StockMovements")]
        [InlineData("AuditLogs")] // written by a second save, after the stock change
        public async Task Transfer_WhenAWriteFails_RollsEverythingBack(string table)
        {
            using (var command = _connection.CreateCommand())
            {
                command.CommandText =
                    $"CREATE TRIGGER fail_insert BEFORE INSERT ON {table} BEGIN SELECT RAISE(ABORT, 'injected'); END";
                command.ExecuteNonQuery();
            }

            await Assert.ThrowsAsync<DbUpdateException>(() => TransferAsync(100));

            await AssertUntouchedAsync();
        }

        [Fact]
        public async Task Transfer_WhenNotificationFailsAfterCommit_StillReportsSuccess()
        {
            _notifications
                .Setup(n => n.NotifyStockMovementAsync(
                    It.IsAny<int>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<int>()))
                .ThrowsAsync(new IOException("hub down"));

            await TransferAsync(100);

            Assert.Equal(100, await BalanceAsync(_warehouseB));
            Assert.Equal(2, await MovementCountAsync());
        }

        private ApplicationDbContext CreateContext() =>
            new(new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(_connection).Options);

        private async Task<StockTransferResponse> TransferAsync(int quantity)
        {
            using var context = CreateContext();
            return await new StockMovementService(context, _notifications.Object).TransferStockAsync(
                new StockTransferRequest
                {
                    SourceWarehouseId = _warehouseA,
                    DestinationWarehouseId = _warehouseB,
                    InventoryItemId = _itemId,
                    Quantity = quantity
                });
        }

        private async Task<int> BalanceAsync(int warehouseId)
        {
            using var context = CreateContext();
            return await context.InventoryItems.Where(i => i.WarehouseId == warehouseId).SumAsync(i => i.Quantity);
        }

        private async Task<int> MovementCountAsync()
        {
            using var context = CreateContext();
            return await context.StockMovements.CountAsync();
        }

        private async Task AssertUntouchedAsync()
        {
            Assert.Equal(100, await BalanceAsync(_warehouseA));
            Assert.Equal(0, await BalanceAsync(_warehouseB));
            Assert.Equal(0, await MovementCountAsync());
        }
    }
}
