using System.Net;
using System.Net.Http.Json;
using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using LogisticsAPI.Repositories;
using LogisticsAPI.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Moq;
using Xunit;

namespace LogisticsAPI.Tests
{
    // Uses real SQLite because the InMemory provider has no transactions or triggers.
    public class StockConservationTests : IDisposable
    {
        private readonly SqliteConnection _connection = new("DataSource=:memory:");
        private readonly INotificationService _notifications = new Mock<INotificationService>().Object;
        private readonly int _itemId;
        private readonly int _orderId;

        public StockConservationTests()
        {
            _connection.Open();
            using var context = CreateContext();
            context.Database.EnsureCreated();

            // Prevent the application startup seeder from adding sample inventory.
            context.Categories.Add(new Category { Name = "Test" });
            var item = new InventoryItem { SKU = "CON-001", Name = "Widget", Quantity = 100 };
            var order = new PurchaseOrder
            {
                Supplier = new Supplier { Name = "Test supplier" },
                Status = PurchaseOrderStatus.Shipped
            };
            order.Items.Add(new PurchaseOrderItem { InventoryItem = item, Quantity = 20, UnitPrice = 1m });
            context.PurchaseOrders.Add(order);
            context.SaveChanges();

            (_itemId, _orderId) = (item.Id, order.Id);
        }

        public void Dispose() => _connection.Dispose();

        [Fact]
        public async Task Movement_NotificationFailureDoesNotReportACommittedReceiptAsFailed()
        {
            var notifications = new Mock<INotificationService>();
            notifications.Setup(n => n.NotifyStockMovementAsync(It.IsAny<int>(), It.IsAny<string>(), "IN", 50))
                .ThrowsAsync(new IOException("Synthetic notification failure"));
            using var context = CreateContext();
            var result = await new StockMovementService(context, notifications.Object)
                .RecordMovementAsync(Movement("IN", 50));

            notifications.Verify(n => n.NotifyStockMovementAsync(result.Id, It.IsAny<string>(), "IN", 50), Times.Once);
            Assert.Equal(150, await QuantityAsync());
            Assert.Equal(1, await MovementCountAsync());
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public async Task FailedSave_RetriesWithExactlyOneAudit(bool useAsync)
        {
            using var context = CreateContext();
            var auditCount = await context.AuditLogs.CountAsync();
            var item = await context.InventoryItems.SingleAsync();
            item.Quantity = 120;
            Execute("CREATE TRIGGER fail_audit BEFORE INSERT ON AuditLogs BEGIN SELECT RAISE(ABORT, 'injected'); END");
            if (useAsync)
                await Assert.ThrowsAsync<DbUpdateException>(() => context.SaveChangesAsync());
            else
                Assert.Throws<DbUpdateException>(() => context.SaveChanges());
            Assert.Equal(100, await QuantityAsync());

            Execute("DROP TRIGGER fail_audit");
            Assert.Equal(1, useAsync ? await context.SaveChangesAsync() : context.SaveChanges());
            Assert.Equal(120, await QuantityAsync());
            Assert.Equal(auditCount + 1, await context.AuditLogs.CountAsync());
        }

        [Fact]
        public async Task Conflict_Returns409WithoutDatabaseDetails()
        {
            var http = new Microsoft.AspNetCore.Http.DefaultHttpContext();
            http.Response.Body = new MemoryStream();
            var middleware = new LogisticsAPI.Middleware.ErrorHandlingMiddleware(
                _ => throw new DbUpdateConcurrencyException("internal database detail"),
                Microsoft.Extensions.Logging.Abstractions.NullLogger<LogisticsAPI.Middleware.ErrorHandlingMiddleware>.Instance);
            await middleware.InvokeAsync(http);
            Assert.Equal(409, http.Response.StatusCode);
            http.Response.Body.Position = 0;
            var body = await new StreamReader(http.Response.Body).ReadToEndAsync();
            Assert.Contains("Reload", body);
            Assert.DoesNotContain("internal database detail", body);
        }

        [Fact]
        public async Task Movement_WhenAuditWriteFails_ApiRetryCountsStockOnce()
        {
            using var factory = new CustomWebAppFactory();
            using var app = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll<DbContextOptions<ApplicationDbContext>>();
                services.AddDbContext<ApplicationDbContext>(options => options.UseSqlite(_connection));
            }));
            using var client = app.CreateClient();
            client.DefaultRequestHeaders.Add("X-Tenant-Id", "1");
            var receipt = Movement("IN", 50);

            Execute("CREATE TRIGGER fail_audit BEFORE INSERT ON AuditLogs BEGIN SELECT RAISE(ABORT, 'injected'); END");
            using var failed = await client.PostAsJsonAsync("/api/StockMovement", receipt);
            Assert.Equal(HttpStatusCode.InternalServerError, failed.StatusCode);

            Execute("DROP TRIGGER fail_audit");
            using var retried = await client.PostAsJsonAsync("/api/StockMovement", receipt);
            Assert.Equal(HttpStatusCode.Created, retried.StatusCode);

            // The failed request must have stored nothing, so only the retry counts.
            Assert.Equal(150, await QuantityAsync());
            Assert.Equal(1, await MovementCountAsync());
        }

        [Fact]
        public async Task Movement_OverlappingAnother_KeepsStockEqualToTheLog()
        {
            var error = await OverlapAsync(
                context => new StockMovementService(context, _notifications).RecordMovementAsync(Movement("IN", 50)),
                () => IssueAsync(60));

            // Either both count, or the stale one is refused and changes nothing.
            Assert.Equal(error == null ? 90 : 40, await QuantityAsync());
            Assert.Equal(error == null ? 2 : 1, await MovementCountAsync());
        }

        [Fact]
        public async Task NameEdit_OverlappingAQuantityEdit_DoesNotRestoreOldStock()
        {
            var error = await OverlapAsync(
                context => EditAsync(context, new UpdateInventoryItemRequest { Name = "Renamed" }),
                async () =>
                {
                    using var other = CreateContext();
                    await EditAsync(other, new UpdateInventoryItemRequest { Quantity = 40 });
                });

            Assert.Equal(40, await QuantityAsync());
            using var check = CreateContext();
            Assert.Equal(error == null ? "Renamed" : "Widget", (await check.InventoryItems.SingleAsync()).Name);
        }

        // A concurrency check on Quantity alone cannot catch this one.
        [Fact]
        public async Task NameEdit_OverlappingARelocation_DoesNotRestoreTheOldLocation()
        {
            await OverlapAsync(
                context => EditAsync(context, new UpdateInventoryItemRequest { Name = "Renamed" }),
                async () =>
                {
                    using var other = CreateContext();
                    await EditAsync(other, new UpdateInventoryItemRequest { Location = "Shelf B" });
                });

            using var check = CreateContext();
            Assert.Equal("Shelf B", (await check.InventoryItems.SingleAsync()).Location);
        }

        [Fact]
        public async Task Delivery_OverlappingAnIssue_DoesNotRestoreIssuedStock()
        {
            var error = await OverlapAsync(
                context => SetStatusAsync(context, PurchaseOrderStatus.Delivered),
                () => IssueAsync(60));

            Assert.Equal(error == null ? 60 : 40, await QuantityAsync());
            Assert.Equal(error == null ? PurchaseOrderStatus.Delivered : PurchaseOrderStatus.Shipped, await StatusAsync());
        }

        // Delivered already passes, because both requests write the same total. It guards against
        // a fix that adds stock in SQL without also checking the stored status.
        [Theory]
        [InlineData(PurchaseOrderStatus.Delivered)]
        [InlineData(PurchaseOrderStatus.Cancelled)]
        public async Task StatusChange_OverlappingADelivery_KeepsOneReceipt(PurchaseOrderStatus stale)
        {
            await OverlapAsync(
                context => SetStatusAsync(context, stale),
                async () =>
                {
                    using var other = CreateContext();
                    await SetStatusAsync(other, PurchaseOrderStatus.Delivered);
                });

            Assert.Equal(120, await QuantityAsync());
            Assert.Equal(PurchaseOrderStatus.Delivered, await StatusAsync());
        }

        [Fact]
        public async Task Movement_ThatExceedsTheMaximumQuantity_ChangesNothing()
        {
            using var context = CreateContext();
            var service = new StockMovementService(context, _notifications);

            var error = await Record.ExceptionAsync(() => service.RecordMovementAsync(Movement("IN", int.MaxValue)));

            Assert.Equal(100, await QuantityAsync());
            Assert.Equal(0, await MovementCountAsync());
            Assert.NotNull(error);
        }

        [Fact]
        public async Task Delivery_ThatExceedsTheMaximumQuantity_ChangesNothing()
        {
            using (var context = CreateContext())
                await EditAsync(context, new UpdateInventoryItemRequest { Quantity = int.MaxValue });

            using var delivery = CreateContext();
            var error = await Record.ExceptionAsync(() => SetStatusAsync(delivery, PurchaseOrderStatus.Delivered));

            Assert.Equal(int.MaxValue, await QuantityAsync());
            Assert.Equal(PurchaseOrderStatus.Shipped, await StatusAsync());
            Assert.NotNull(error);
        }

        // Runs `other` after `stale` has read its rows and before it saves them, so the overlap needs no timing.
        private async Task<Exception?> OverlapAsync(Func<ApplicationDbContext, Task> stale, Func<Task> other)
        {
            var ran = false;
            using var context = new InterruptedContext(Options(), async () =>
            {
                await other();
                ran = true;
            });

            var error = await Record.ExceptionAsync(() => stale(context));

            Assert.True(ran, $"The overlapping change did not complete: {error}");
            Assert.True(error is null or DbUpdateConcurrencyException, $"Unexpected failure: {error}");
            return error;
        }

        private sealed class InterruptedContext : ApplicationDbContext
        {
            private Func<Task>? _beforeFirstSave;

            public InterruptedContext(DbContextOptions<ApplicationDbContext> options, Func<Task> beforeFirstSave)
                : base(options) => _beforeFirstSave = beforeFirstSave;

            public override async Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
            {
                var action = _beforeFirstSave;
                _beforeFirstSave = null;
                if (action != null) await action();
                return await base.SaveChangesAsync(cancellationToken);
            }
        }

        private DbContextOptions<ApplicationDbContext> Options() =>
            new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(_connection).Options;

        private ApplicationDbContext CreateContext() => new(Options());

        private CreateStockMovementRequest Movement(string type, int quantity) =>
            new() { InventoryItemId = _itemId, Type = type, Quantity = quantity };

        private async Task IssueAsync(int quantity)
        {
            using var context = CreateContext();
            await new StockMovementService(context, _notifications).RecordMovementAsync(Movement("OUT", quantity));
        }

        private async Task EditAsync(ApplicationDbContext context, UpdateInventoryItemRequest request)
        {
            using var cache = new MemoryCache(new MemoryCacheOptions());
            await new InventoryService(new UnitOfWork(context), _notifications, cache).UpdateItemAsync(_itemId, request);
        }

        private Task SetStatusAsync(ApplicationDbContext context, PurchaseOrderStatus status) =>
            new PurchaseOrderService(context, _notifications).UpdateOrderStatusAsync(
                _orderId, new UpdatePurchaseOrderStatusRequest { Status = status });

        private async Task<int> QuantityAsync()
        {
            using var context = CreateContext();
            return (await context.InventoryItems.SingleAsync()).Quantity;
        }

        private async Task<int> MovementCountAsync()
        {
            using var context = CreateContext();
            return await context.StockMovements.CountAsync();
        }

        private async Task<PurchaseOrderStatus> StatusAsync()
        {
            using var context = CreateContext();
            return (await context.PurchaseOrders.SingleAsync()).Status;
        }

        private void Execute(string sql)
        {
            using var command = _connection.CreateCommand();
            command.CommandText = sql;
            command.ExecuteNonQuery();
        }
    }
}
