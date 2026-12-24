using System.Data.Common;
using System.Net;
using System.Text.Json;
using LogisticsAPI.Data;
using LogisticsAPI.Models;
using LogisticsAPI.Services;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Moq;
using Xunit;

namespace LogisticsAPI.Tests
{
    // Does the answer to a delete match what the database did? Uses real SQLite because the
    // InMemory provider has no foreign keys. Stored rows are checked before the answer, so a
    // failure on the answer means that the data was as expected.
    public class InventoryDeleteOutcomeTests : IDisposable
    {
        // Unlike the generated ids of the other rows, so that a check on the wrong id column is caught.
        private const int ItemId = 41;
        private const int SupplierId = 52;

        private readonly SqliteConnection _connection = new("DataSource=:memory:");
        private readonly Mock<INotificationService> _notifications = new();
        private readonly LostCommit _lostCommit = new();
        private readonly CustomWebAppFactory _factory = new();
        private readonly WebApplicationFactory<Program> _app;
        private readonly HttpClient _client;

        public InventoryDeleteOutcomeTests()
        {
            _connection.Open();
            using (var context = CreateContext())
            {
                context.Database.EnsureCreated();

                // Prevent the application startup seeder from adding sample inventory.
                context.Categories.Add(new Category { Name = "Test" });
                context.InventoryItems.Add(new InventoryItem { Id = ItemId, SKU = "DEL-001", Name = "Widget", Quantity = 100 });
                context.Suppliers.Add(new Supplier { Id = SupplierId, Name = "Test supplier" });

                // History of other rows must never block a delete.
                var otherItem = new InventoryItem { SKU = "DEL-002", Name = "Other", Quantity = 100 };
                var otherOrder = new PurchaseOrder { Supplier = new Supplier { Name = "Other supplier" } };
                otherOrder.Items.Add(new PurchaseOrderItem { InventoryItem = otherItem, Quantity = 1, UnitPrice = 1m });
                context.PurchaseOrders.Add(otherOrder);
                context.StockMovements.Add(new StockMovement { InventoryItem = otherItem, Type = "IN", Quantity = 1 });
                context.SaveChanges();
            }

            _app = _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll<DbContextOptions<ApplicationDbContext>>();
                services.AddDbContext<ApplicationDbContext>(options =>
                    options.UseSqlite(_connection).AddInterceptors(_lostCommit));
                services.RemoveAll<INotificationService>();
                services.AddSingleton(_notifications.Object);
            }));
            _client = _app.CreateClient();
            _client.DefaultRequestHeaders.Add("X-Tenant-Id", "1");
        }

        public void Dispose()
        {
            _client.Dispose();
            _app.Dispose();
            _factory.Dispose();
            _connection.Dispose();
        }

        [Fact]
        public async Task Item_WithAMovement_IsRefusedWithAReason()
        {
            Add(new StockMovement { InventoryItemId = ItemId, Type = "IN", Quantity = 1 });

            await AssertRefusedAsync("InventoryItems", ItemId, $"/api/Inventory/{ItemId}");
        }

        [Fact]
        public async Task Item_OnADeliveredOrderWithoutAMovement_IsRefusedWithAReason()
        {
            var order = Order(PurchaseOrderStatus.Delivered);
            order.Items.Add(new PurchaseOrderItem { InventoryItemId = ItemId, Quantity = 1, UnitPrice = 1m });
            Add(order);

            await AssertRefusedAsync("InventoryItems", ItemId, $"/api/Inventory/{ItemId}");
        }

        [Theory]
        [InlineData(PurchaseOrderStatus.Delivered)]
        [InlineData(PurchaseOrderStatus.Cancelled)]
        public async Task Supplier_WithOnlyAnInactiveOrder_IsRefusedWithAReason(PurchaseOrderStatus status)
        {
            Add(Order(status));

            await AssertRefusedAsync("Suppliers", SupplierId, $"/api/Supplier/{SupplierId}");
        }

        [Theory]
        [InlineData(typeof(IOException))]
        [InlineData(typeof(InvalidOperationException))]
        public async Task Item_DeletedBeforeTheNotificationFails_IsReportedAsDeleted(Type failure)
        {
            _notifications.Setup(n => n.NotifyInventoryChangedAsync(ItemId, "Deleted"))
                .ThrowsAsync((Exception)Activator.CreateInstance(failure)!);
            var before = await StoredAsync();

            using var response = await _client.DeleteAsync($"/api/Inventory/{ItemId}");

            Assert.Equal(before with { Items = before.Items - 1, DeleteAudits = 1 }, await StoredAsync());
            _notifications.Verify(n => n.NotifyInventoryChangedAsync(ItemId, "Deleted"), Times.Once);
            Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        }

        // The trigger also raises SQLite error 19, so a fix must not call every constraint error a refusal.
        [Theory]
        [InlineData("Inventory", ItemId)]
        [InlineData("Supplier", SupplierId)]
        public async Task Delete_WhenTheSaveItselfFails_StaysUnconfirmed(string resource, int id)
        {
            Execute("CREATE TRIGGER fail_audit BEFORE INSERT ON AuditLogs BEGIN SELECT RAISE(ABORT, 'injected'); END");
            var before = await StoredAsync();

            using var response = await _client.DeleteAsync($"/api/{resource}/{id}");

            Assert.Equal(before, await StoredAsync());
            _notifications.VerifyNoOtherCalls();
            Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        }

        // The delete is stored, but the save throws the same kind of exception as a refusal would.
        [Theory]
        [InlineData("Inventory", ItemId)]
        [InlineData("Supplier", SupplierId)]
        public async Task Delete_WhenTheCommitResultIsLost_IsNotReportedAsRefused(string resource, int id)
        {
            _lostCommit.Enabled = true;
            var before = await StoredAsync();

            using var response = await _client.DeleteAsync($"/api/{resource}/{id}");
            var body = await response.Content.ReadAsStringAsync();

            var after = await StoredAsync();
            Assert.Equal(1, after.DeleteAudits);
            Assert.Equal(before.Items + before.Suppliers - 1, after.Items + after.Suppliers);
            Assert.False(response.IsSuccessStatusCode);
            using var json = JsonDocument.Parse(body);
            Assert.Equal(JsonValueKind.Object, json.RootElement.ValueKind); // Not a plain reason.
        }

        [Fact]
        public async Task Supplier_WithAnActiveOrder_IsRefusedWithAReason()
        {
            Add(Order(PurchaseOrderStatus.Pending));

            await AssertRefusedAsync("Suppliers", SupplierId, $"/api/Supplier/{SupplierId}");
        }

        [Fact]
        public async Task UnusedRows_AreDeletedOnceAndThenMissing()
        {
            var before = await StoredAsync();
            foreach (var expected in new[] { HttpStatusCode.NoContent, HttpStatusCode.NotFound })
            {
                using var item = await _client.DeleteAsync($"/api/Inventory/{ItemId}");
                using var supplier = await _client.DeleteAsync($"/api/Supplier/{SupplierId}");

                Assert.Equal(before with { Items = before.Items - 1, Suppliers = before.Suppliers - 1, DeleteAudits = 2 }, await StoredAsync());
                _notifications.Verify(n => n.NotifyInventoryChangedAsync(ItemId, "Deleted"), Times.Once);
                Assert.Equal((expected, expected), (item.StatusCode, supplier.StatusCode));
            }
        }

        // A refusal changes nothing and gives a plain reason, as SupplierController already does. A 5xx, or
        // a 400 with an error object, is also what an unknown result looks like, so it does not count.
        private async Task AssertRefusedAsync(string table, int id, string url)
        {
            // Without this the test could pass or fail only because foreign keys are off.
            var blocked = Assert.Throws<SqliteException>(() => Execute($"DELETE FROM {table} WHERE Id = {id}"));
            Assert.Equal(19, blocked.SqliteErrorCode); // SQLITE_CONSTRAINT
            var before = await StoredAsync();

            using var response = await _client.DeleteAsync(url);
            var body = await response.Content.ReadAsStringAsync();

            Assert.Equal(before, await StoredAsync());
            _notifications.VerifyNoOtherCalls();
            Assert.Contains(response.StatusCode, new[] { HttpStatusCode.BadRequest, HttpStatusCode.Conflict });
            using var json = JsonDocument.Parse(body);
            Assert.Equal(JsonValueKind.String, json.RootElement.ValueKind);
            var reason = json.RootElement.GetString()!;
            Assert.False(string.IsNullOrWhiteSpace(reason));
            Assert.DoesNotMatch("(?i)entity|constraint|exception", reason);
        }

        private sealed class LostCommit : DbTransactionInterceptor
        {
            public bool Enabled { get; set; }

            public override Task TransactionCommittedAsync(
                DbTransaction transaction, TransactionEndEventData eventData, CancellationToken cancellationToken = default) =>
                Enabled ? throw new InvalidOperationException("injected") : Task.CompletedTask;
        }

        private sealed record Stored(int Items, int Suppliers, int Movements, int Orders, int OrderLines, int DeleteAudits);

        private async Task<Stored> StoredAsync()
        {
            using var context = CreateContext();
            return new Stored(
                await context.InventoryItems.CountAsync(),
                await context.Suppliers.CountAsync(),
                await context.StockMovements.CountAsync(),
                await context.PurchaseOrders.CountAsync(),
                await context.PurchaseOrderItems.CountAsync(),
                await context.AuditLogs.CountAsync(a => a.Action == "Delete"));
        }

        private PurchaseOrder Order(PurchaseOrderStatus status) => new() { SupplierId = SupplierId, Status = status };

        private void Add(object entity)
        {
            using var context = CreateContext();
            context.Add(entity);
            context.SaveChanges();
        }

        private ApplicationDbContext CreateContext() =>
            new(new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(_connection).Options);

        private void Execute(string sql)
        {
            using var command = _connection.CreateCommand();
            command.CommandText = sql;
            command.ExecuteNonQuery();
        }
    }
}
