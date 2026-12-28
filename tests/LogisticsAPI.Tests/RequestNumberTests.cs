using System.Net;
using System.Net.Http.Json;
using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogisticsAPI.Tests
{
    // A client that got no answer sends the same request again with the same number. Real SQLite in a file, because two
    // requests at the same time need two connections.
    public class RequestNumberTests : IDisposable
    {
        private const int Labels = 41;
        private readonly string _file = Path.Combine(Path.GetTempPath(), $"numbers-{Guid.NewGuid():N}.db");
        private readonly CustomWebAppFactory _factory = new();
        private readonly WebApplicationFactory<Program> _app;
        private readonly HttpClient _client;

        public RequestNumberTests()
        {
            using (var context = CreateContext())
            {
                context.Database.EnsureCreated();
                context.Categories.Add(new Category { Id = 61, Name = "Test" }); // So that no sample data is added.
                context.Warehouses.AddRange(new Warehouse { Id = 31, Name = "A", Capacity = 100 }, new Warehouse { Id = 32, Name = "B", Capacity = 100 });
                context.InventoryItems.Add(new InventoryItem { Id = Labels, SKU = "LBL", Name = "Labels", Quantity = 12, WarehouseId = 31 });
                context.Suppliers.Add(new Supplier { Id = 52, Name = "Supplier" });
                context.SaveChanges();
            }
            _app = _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
                services.ReplaceDatabase(options => options.UseSqlite(Connection))));
            _client = _app.CreateClient();
            _client.DefaultRequestHeaders.Add("X-Tenant-Id", "1");
        }

        private string Connection => $"Data Source={_file}";

        public void Dispose()
        {
            _client.Dispose();
            _app.Dispose();
            _factory.Dispose();
            SqliteConnection.ClearAllPools();
            File.Delete(_file);
        }

        private ApplicationDbContext CreateContext() => new(new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(Connection).Options);

        private Task<HttpResponseMessage> TakeAsync(int quantity, string? number, int? expected = null) => _client.PostAsJsonAsync("/api/StockMovement",
            new { inventoryItemId = Labels, type = "OUT", quantity, reason = "Taken from the stack", requestId = number, expectedStock = expected });
        private Task<HttpResponseMessage> UndoAsync(int movement, string? number) =>
            _client.PostAsJsonAsync($"/api/StockMovement/{movement}/reverse", new { requestId = number });
        private Task<HttpResponseMessage> OrderAsync(string number, int quantity = 7) => _client.PostAsJsonAsync("/api/PurchaseOrder",
            new { supplierId = 52, requestId = number, items = new[] { new { inventoryItemId = Labels, quantity, unitPrice = 1.5 } } });
        private Task<HttpResponseMessage> MoveAsync(int order, string status, string number) =>
            _client.PutAsJsonAsync($"/api/PurchaseOrder/{order}/status", new { status, requestId = number });
        private static async Task<int> IdAsync(HttpResponseMessage response)
        {
            Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
            return (await response.Content.ReadFromJsonAsync<Numbered>())!.Id;
        }
        private record Numbered(int Id);
        private static async Task RefusedAsync(string reason, HttpResponseMessage response, HttpStatusCode status = HttpStatusCode.BadRequest)
        {
            Assert.Equal(status, response.StatusCode);
            Assert.Equal(reason, await response.Content.ReadFromJsonAsync<string>());
        }
        private int Stock() { using var context = CreateContext(); return context.InventoryItems.Single(i => i.Id == Labels).Quantity; }
        private int Movements() { using var context = CreateContext(); return context.StockMovements.Count(); }

        [Fact]
        public async Task TwoTabsThatTakeTheSameEachUndoTheirOwn()
        {
            // The first request of tab A never arrived. Tab B takes as many meanwhile, and then A sends its request again.
            var b = await IdAsync(await TakeAsync(3, "tab-b-take"));
            var a = await IdAsync(await TakeAsync(3, "tab-a-take"));
            Assert.NotEqual(a, b);
            Assert.Equal(6, Stock());

            await IdAsync(await UndoAsync(a, "tab-a-undo"));
            await IdAsync(await UndoAsync(b, "tab-b-undo"));
            Assert.Equal(12, Stock());
            await RefusedAsync("This was already undone.", await UndoAsync(b, "tab-a-again"), HttpStatusCode.Conflict);
            await RefusedAsync("This was already undone.", await UndoAsync(b, null), HttpStatusCode.Conflict);
            Assert.Equal(12, Stock());
        }

        [Fact]
        public async Task RetryingADeletedOrderDoesNotCreateAnother()
        {
            var id = await IdAsync(await OrderAsync("deleted-order"));
            (await _client.DeleteAsync($"/api/PurchaseOrder/{id}")).EnsureSuccessStatusCode();
            await RefusedAsync("This order was already placed and has since been deleted.", await OrderAsync("deleted-order"));
            using var context = CreateContext();
            Assert.Empty(context.PurchaseOrders);
        }

        [Fact]
        public async Task TwoTabsThatOrderTheSameEachCancelTheirOwn()
        {
            var b = await IdAsync(await OrderAsync("tab-b-order"));
            var a = await IdAsync(await OrderAsync("tab-a-order"));
            Assert.Equal(a, await IdAsync(await OrderAsync("tab-a-order")));
            Assert.NotEqual(a, b);

            await IdAsync(await MoveAsync(a, "Cancelled", "tab-a-undo"));
            using var context = CreateContext();
            Assert.Equal(PurchaseOrderStatus.Cancelled, context.PurchaseOrders.Single(o => o.Id == a).Status);
            Assert.Equal(PurchaseOrderStatus.Pending, context.PurchaseOrders.Single(o => o.Id == b).Status);
        }

        [Fact]
        public async Task TheSameNumberAgainGetsTheFirstAnswerAndDoesNothing()
        {
            var taken = await IdAsync(await TakeAsync(3, "take-number", expected: 12));
            Assert.Equal(taken, await IdAsync(await TakeAsync(3, "take-number", expected: 12)));
            Assert.Equal(9, Stock());
            var undone = await IdAsync(await UndoAsync(taken, "undo-number"));
            Assert.Equal(undone, await IdAsync(await UndoAsync(taken, "undo-number")));
            Assert.Equal(12, Stock());

            var order = await IdAsync(await OrderAsync("order-number"));
            foreach (var status in new[] { "Approved", "Shipped", "Delivered", "Delivered" }) await IdAsync(await MoveAsync(order, status, $"{status}-number"));
            Assert.Equal(19, Stock());
            Assert.Equal(3, Movements());
        }

        [Fact]
        public async Task TheSameNumberAtTheSameTimeIsDoneOnce()
        {
            var answers = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => TakeAsync(2, "at-once-number")));
            var ids = await Task.WhenAll(answers.Select(IdAsync));
            Assert.Single(ids.Distinct());
            Assert.Equal(10, Stock());

            var undos = await Task.WhenAll(Enumerable.Range(0, 6).Select(i => UndoAsync(ids[0], $"undo-by-tab-{i}")));
            Assert.Single(undos, u => u.IsSuccessStatusCode);
            Assert.All(undos.Where(u => !u.IsSuccessStatusCode), u => Assert.Equal(HttpStatusCode.Conflict, u.StatusCode));
            Assert.Equal(12, Stock());
        }

        [Fact]
        public async Task ACopyAtTheSameTimeIsNotToldThatNothingWasSaved()
        {
            // The first one changes the stock that the others expect, or the status that they start from.
            for (var stock = 12; stock > 4; stock--)
            {
                var takes = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => TakeAsync(1, $"at-once-{stock}", expected: stock)));
                Assert.Single((await Task.WhenAll(takes.Select(IdAsync))).Distinct());
                Assert.Equal(stock - 1, Stock());
            }

            var order = await IdAsync(await OrderAsync("order-number"));
            foreach (var status in new[] { "Approved", "Shipped", "Delivered" })
                await Task.WhenAll((await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => MoveAsync(order, status, $"{status}-number")))).Select(IdAsync));
            Assert.Equal(11, Stock());
        }

        [Fact]
        public async Task ANumberIsForOneThing()
        {
            await IdAsync(await TakeAsync(3, "take-number"));
            await RefusedAsync("This request number was already used for something else.", await TakeAsync(4, "take-number"));
            Assert.Equal(9, Stock());
            await IdAsync(await OrderAsync("order-number"));
            await RefusedAsync("This request number was already used for something else.", await OrderAsync("order-number", quantity: 8));
        }

        [Fact]
        public async Task StockThatTheUserDidNotSeeIsNotTaken()
        {
            await RefusedAsync("The stock has changed to 12 meanwhile, so nothing was saved.", await TakeAsync(3, "take-number", expected: 11));
            Assert.Equal(0, Movements());
            await IdAsync(await TakeAsync(3, "take-number", expected: 12)); // A refused number can be used.
        }

        [Fact]
        public async Task OnlyWhatWasTakenOutCanBePutBack()
        {
            const string Reason = "Only stock that was taken out can be put back.";
            var taken = await IdAsync(await TakeAsync(3, "take-number"));
            await RefusedAsync(Reason, await UndoAsync(await IdAsync(await UndoAsync(taken, "undo-number")), "undo-of-undo"));
            using var transfer = await _client.PostAsJsonAsync("/api/StockMovement/transfer", new { inventoryItemId = Labels, sourceWarehouseId = 31, destinationWarehouseId = 32, quantity = 12 });
            var moved = (await transfer.Content.ReadFromJsonAsync<StockTransferResponse>())!;
            await RefusedAsync(Reason, await UndoAsync(moved.OutMovement.Id, "undo-transfer"));
            Assert.Equal(HttpStatusCode.NotFound, (await UndoAsync(999, "undo-nothing")).StatusCode);
            Assert.Equal(12, Stock());
        }

        [Fact]
        public async Task TheDatabaseItselfRefusesASecondReversal()
        {
            using var context = CreateContext();
            context.RequestRecords.Add(new RequestRecord { Key = "one", What = "undo", EntityId = 1, ReversesId = 168 });
            await context.SaveChangesAsync();
            context.RequestRecords.Add(new RequestRecord { Key = "two", What = "undo", EntityId = 2, ReversesId = 168 });
            await Assert.ThrowsAsync<DbUpdateException>(() => context.SaveChangesAsync());
        }

        [Fact]
        public async Task ADatabaseFromBeforeGetsTheTableOnce()
        {
            using (var context = CreateContext())
            {
                context.Database.ExecuteSqlRaw("DROP TABLE RequestRecords");
                await SeedData.AddRequestRecordsAsync(context);
                await SeedData.AddRequestRecordsAsync(context);
            }
            await TheDatabaseItselfRefusesASecondReversal();
            await IdAsync(await TakeAsync(3, "take-number"));
        }

        [Fact]
        public async Task TwoStartsAtTheSameTimeAddTheTableOnce()
        {
            for (var round = 0; round < 10; round++)
            {
                using (var context = CreateContext()) context.Database.ExecuteSqlRaw("DROP TABLE RequestRecords");
                await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Task.Run(async () =>
                {
                    using var context = CreateContext();
                    await SeedData.AddRequestRecordsAsync(context);
                })));
            }
            await TheDatabaseItselfRefusesASecondReversal();
        }

        [Fact]
        public async Task ANumberBelongsToItsTenant()
        {
            using (var context = CreateContext())
            {
                context.SetTenantId(2);
                context.RequestRecords.Add(new RequestRecord { Key = "take-number", What = "something else", EntityId = 5 });
                await context.SaveChangesAsync();
            }
            await IdAsync(await TakeAsync(3, "take-number"));
            Assert.Equal(9, Stock());
        }
    }
}
