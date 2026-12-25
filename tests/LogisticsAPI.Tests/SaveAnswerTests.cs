using System.Data.Common;
using System.Net;
using System.Net.Http.Json;
using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace LogisticsAPI.Tests
{
    // What the API answers when the database fails: 500 when nobody can know whether the change was saved, 409 only when
    // it certainly was not. Real SQLite, with made-up exceptions thrown before a command or after the commit.
    public class SaveAnswerTests : IDisposable
    {
        private const string Unknown = "The server had a problem, so this may or may not have been saved. Check the history before you try again.";
        private const string Undone = "The record changed while you were editing. Reload and try again.";
        private const string DatabaseText = "made-up text of the database";

        private const string Reservations = "Confirmation Code,Check-In,Check-Out,Nights,Nightly Rate,Cleaning Fee,Service Fee,Total Payout\n"
            + "MADEUP1,2026-03-01,2026-03-03,2,100,0,0,200\n";

        private static readonly Dictionary<string, (HttpMethod Method, string Url, object? Body)> Saves = new()
        {
            ["movement"] = (HttpMethod.Post, "/api/StockMovement", new { inventoryItemId = 41, type = "IN", quantity = 5 }),
            ["transfer"] = (HttpMethod.Post, "/api/StockMovement/transfer",
                new { inventoryItemId = 41, sourceWarehouseId = 31, destinationWarehouseId = 32, quantity = 20 }),
            ["create order"] = (HttpMethod.Post, "/api/PurchaseOrder",
                new { supplierId = 52, items = new[] { new { inventoryItemId = 41, quantity = 2, unitPrice = 1.5 } } }),
            ["receive order"] = (HttpMethod.Put, "/api/PurchaseOrder/71/status", new { status = "Delivered" }),
            ["delete order"] = (HttpMethod.Delete, "/api/PurchaseOrder/71", null),
            ["delete category"] = (HttpMethod.Delete, "/api/Category/61", null),
            ["delete warehouse"] = (HttpMethod.Delete, "/api/Warehouse/33", null),
            ["delete supplier"] = (HttpMethod.Delete, "/api/Supplier/53", null),
            ["delete item"] = (HttpMethod.Delete, "/api/Inventory/42", null),
            ["create item"] = (HttpMethod.Post, "/api/Inventory", new { sku = "NEW-1", name = "New", quantity = 1 }),
            ["edit item"] = (HttpMethod.Put, "/api/Inventory/41", new { quantity = 7 }),
            ["reservation upload"] = (HttpMethod.Post, "/api/Reservations/upload", null),
            ["item import"] = (HttpMethod.Post, "/api/Import/inventory", null)
        };

        private readonly SqliteConnection _connection = new("DataSource=:memory:");
        private readonly Fault _fault = new();
        private readonly CustomWebAppFactory _factory = new();
        private readonly WebApplicationFactory<Program> _app;
        private readonly HttpClient _client;

        public SaveAnswerTests()
        {
            _connection.Open();
            using (var context = CreateContext())
            {
                context.Database.EnsureCreated();
                context.Categories.AddRange(new Category { Id = 61, Name = "Unused" }, new Category { Id = 62, Name = "Used" });
                context.Warehouses.AddRange(
                    new Warehouse { Id = 31, Name = "A", Capacity = 1000 },
                    new Warehouse { Id = 32, Name = "B", Capacity = 1000 },
                    new Warehouse { Id = 33, Name = "Unused", Capacity = 1000 });
                context.InventoryItems.AddRange(
                    new InventoryItem { Id = 41, SKU = "ITM-041", Name = "Widget", Quantity = 20, WarehouseId = 31 },
                    new InventoryItem { Id = 42, SKU = "ITM-042", Name = "Unused", Quantity = 1 },
                    new InventoryItem { Id = 43, SKU = "ITM-043", Name = "In a category", Quantity = 1, CategoryId = 62 });
                context.Suppliers.AddRange(new Supplier { Id = 52, Name = "Supplier" }, new Supplier { Id = 53, Name = "Unused" },
                    new Supplier { Id = 54, Name = "Past" });
                var order = new PurchaseOrder { Id = 71, SupplierId = 52, Status = PurchaseOrderStatus.Shipped };
                order.Items.Add(new PurchaseOrderItem { InventoryItemId = 41, Quantity = 3, UnitPrice = 1m });
                var tooMuch = new PurchaseOrder { Id = 73, SupplierId = 52, Status = PurchaseOrderStatus.Shipped };
                tooMuch.Items.Add(new PurchaseOrderItem { InventoryItemId = 41, Quantity = int.MaxValue, UnitPrice = 1m });
                context.PurchaseOrders.AddRange(order, tooMuch, new PurchaseOrder { Id = 72, SupplierId = 54, Status = PurchaseOrderStatus.Delivered });
                context.SaveChanges();
            }

            _app = _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll<DbContextOptions<ApplicationDbContext>>();
                services.AddDbContext<ApplicationDbContext>(options =>
                    options.UseSqlite(_connection).AddInterceptors(new FaultyCommands(_fault), new FaultyCommit(_fault)));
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

        public static IEnumerable<object[]> LostAnswers =>
            from save in Saves.Keys
            from error in new[] { "invalid operation", "argument" }
            select new object[] { save, error };

        [Theory]
        [MemberData(nameof(LostAnswers))]
        public async Task LostCommitAnswer_IsUnknown_NotARefusal(string save, string error)
        {
            var before = await StoredAsync();
            _fault.Throw(Error(error), afterCommit: true);

            using var response = await SendAsync(save);

            Assert.True(_fault.Happened);
            Assert.NotEqual(before, await StoredAsync());
            await AssertAnswerAsync(HttpStatusCode.InternalServerError, Unknown, response);
        }

        [Theory]
        [InlineData("/api/Inventory")]
        [InlineData("/api/StockMovement")]
        [InlineData("/api/PurchaseOrder/71")]
        [InlineData("/api/Report/valuation")]
        public async Task FailedRead_DoesNotShowDatabaseText(string url)
        {
            _fault.Throw(Error("invalid operation"), command: "SELECT");

            using var response = await _client.GetAsync(url);

            Assert.True(_fault.Happened);
            await AssertAnswerAsync(HttpStatusCode.InternalServerError, "The server had a problem. Try again later.", response);
        }

        [Fact]
        public async Task ImportRowThatCannotBeChecked_DoesNotShowDatabaseText()
        {
            var before = await StoredAsync();
            _fault.Throw(Error("invalid operation"), command: "SELECT");

            using var response = await SendAsync("item import");

            Assert.True(_fault.Happened);
            Assert.Equal(before, await StoredAsync());
            Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
            var result = await response.Content.ReadFromJsonAsync<ImportResult>();
            Assert.Equal("This row could not be checked, so it was not imported. Try it again.", Assert.Single(result!.Errors).Message);
        }

        // The record really changes between reading and saving. The same connection is used, so it is undone with the save.
        [Theory]
        [InlineData("movement", "UPDATE InventoryItems SET Quantity = 19 WHERE Id = 41")]
        [InlineData("edit item", "UPDATE InventoryItems SET Quantity = 19 WHERE Id = 41")]
        [InlineData("receive order", "UPDATE PurchaseOrders SET Status = 'Delivered' WHERE Id = 71")]
        public async Task RecordChangedBeforeTheSave_SavedNothing(string save, string change)
        {
            var before = await StoredAsync();
            _fault.Do(() =>
            {
                using var command = _connection.CreateCommand();
                command.CommandText = change;
                Assert.Equal(1, command.ExecuteNonQuery());
            }, command: "UPDATE");

            using var response = await SendAsync(save);

            Assert.True(_fault.Happened);
            Assert.Equal(before, await StoredAsync());
            await AssertAnswerAsync(HttpStatusCode.Conflict, Undone, response);
        }

        // Refusals keep their status and their text.
        [Theory]
        [InlineData("POST", "/api/StockMovement", "{'inventoryItemId':99,'type':'IN','quantity':1}", "Inventory item not found.")]
        [InlineData("POST", "/api/StockMovement", "{'inventoryItemId':41,'type':'OUT','quantity':21}", "Insufficient stock. Available: 20, Requested: 21")]
        [InlineData("POST", "/api/StockMovement", "{'inventoryItemId':41,'type':'IN','quantity':2147483647}", "Receipt exceeds the maximum stock quantity.")]
        [InlineData("POST", "/api/StockMovement/transfer", "{'inventoryItemId':41,'sourceWarehouseId':31,'destinationWarehouseId':31,'quantity':20}", "Source and destination warehouses must be different.")]
        [InlineData("POST", "/api/StockMovement/transfer", "{'inventoryItemId':41,'sourceWarehouseId':99,'destinationWarehouseId':32,'quantity':20}", "Source warehouse not found.")]
        [InlineData("POST", "/api/StockMovement/transfer", "{'inventoryItemId':41,'sourceWarehouseId':31,'destinationWarehouseId':99,'quantity':20}", "Destination warehouse not found.")]
        [InlineData("POST", "/api/StockMovement/transfer", "{'inventoryItemId':99,'sourceWarehouseId':31,'destinationWarehouseId':32,'quantity':20}", "Inventory item not found.")]
        [InlineData("POST", "/api/StockMovement/transfer", "{'inventoryItemId':41,'sourceWarehouseId':32,'destinationWarehouseId':31,'quantity':20}", "Item 'Widget' is not located in the source warehouse.")]
        [InlineData("POST", "/api/StockMovement/transfer", "{'inventoryItemId':41,'sourceWarehouseId':31,'destinationWarehouseId':32,'quantity':21}", "Insufficient stock. Available: 20, Requested: 21")]
        [InlineData("POST", "/api/StockMovement/transfer", "{'inventoryItemId':41,'sourceWarehouseId':31,'destinationWarehouseId':32,'quantity':5}", "An item can only be stored in one warehouse. Transfer the full quantity (20).")]
        [InlineData("POST", "/api/PurchaseOrder", "{'supplierId':99,'items':[{'inventoryItemId':41,'quantity':1,'unitPrice':1}]}", "Supplier not found.")]
        [InlineData("POST", "/api/PurchaseOrder", "{'supplierId':52,'items':[{'inventoryItemId':99,'quantity':1,'unitPrice':1}]}", "Inventory item with ID 99 not found.")]
        [InlineData("PUT", "/api/PurchaseOrder/71/status", "{'status':'Pending'}", "Cannot transition from 'Shipped' to 'Pending'.")]
        [InlineData("PUT", "/api/PurchaseOrder/73/status", "{'status':'Delivered'}", "Delivery exceeds the maximum stock quantity.")]
        [InlineData("DELETE", "/api/PurchaseOrder/72", null, "Cannot delete a delivered order.")]
        [InlineData("POST", "/api/Category", "{'name':'Used'}", "A category named 'Used' already exists.")]
        [InlineData("PUT", "/api/Category/61", "{'name':'Used'}", "A category named 'Used' already exists.")]
        [InlineData("DELETE", "/api/Category/62", null, "Cannot delete category with associated inventory items.")]
        [InlineData("DELETE", "/api/Supplier/54", null, "Cannot delete a supplier that has past purchase orders.")]
        [InlineData("POST", "/api/Inventory", "{'sku':'ITM-041','name':'Copy','quantity':1}", "An item with SKU 'ITM-041' already exists.")]
        [InlineData("DELETE", "/api/Warehouse/31", null, "Cannot delete warehouse with associated inventory items.")]
        [InlineData("DELETE", "/api/Supplier/52", null, "Cannot delete supplier with active purchase orders.")]
        [InlineData("DELETE", "/api/Inventory/41", null, "Cannot delete an item that has stock movements or purchase orders.")]
        public async Task Refusal_KeepsItsStatusAndText(string method, string url, string? json, string reason)
        {
            var before = await StoredAsync();
            using var request = new HttpRequestMessage(new HttpMethod(method), url);
            if (json != null) request.Content = new StringContent(json.Replace('\'', '"'), null, "application/json");

            using var response = await _client.SendAsync(request);

            Assert.Equal(before, await StoredAsync());
            await AssertAnswerAsync(HttpStatusCode.BadRequest, reason, response);
        }

        private static async Task AssertAnswerAsync(HttpStatusCode status, string text, HttpResponseMessage response)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(status == response.StatusCode, $"{(int)response.StatusCode} {body}");
            Assert.Equal(text, await response.Content.ReadFromJsonAsync<string>());
        }

        private Task<HttpResponseMessage> SendAsync(string save) => _client.SendAsync(Request(save));

        private static HttpRequestMessage Request(string save)
        {
            var (method, url, body) = Saves[save];
            var file = save == "reservation upload" ? Reservations : save == "item import" ? "SKU,Name,Quantity,UnitPrice\nIMP-1,Imported,4,2.50\n" : null;
            return new HttpRequestMessage(method, url)
            {
                Content = file != null ? new MultipartFormDataContent { { new StringContent(file), "file", "made-up.csv" } }
                    : body != null ? JsonContent.Create(body) : null
            };
        }

        // Every row that a save can change, and the number of audit rows.
        private async Task<string> StoredAsync()
        {
            using var context = CreateContext();
            var rows = new List<string>();
            rows.AddRange((await context.InventoryItems.ToListAsync()).Select(i => $"{i.SKU} {i.Quantity} in {i.WarehouseId}"));
            rows.AddRange((await context.PurchaseOrders.ToListAsync()).Select(o => $"order {o.Id} {o.Status}"));
            rows.AddRange((await context.StockMovements.ToListAsync()).Select(m => $"movement {m.Type} {m.Quantity}"));
            rows.AddRange((await context.Reservations.ToListAsync()).Select(r => $"reservation {r.ConfirmationCode}"));
            rows.Add($"{await context.Categories.CountAsync()} {await context.Warehouses.CountAsync()} {await context.Suppliers.CountAsync()} {await context.AuditLogs.CountAsync()}");
            return string.Join("; ", rows);
        }

        private ApplicationDbContext CreateContext() =>
            new(new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(_connection).Options);

        // EF Core wraps the SQL Server errors it takes for passing faults in an InvalidOperationException.
        private static Exception Error(string kind) =>
            kind == "argument" ? new ArgumentException(DatabaseText) : new InvalidOperationException(DatabaseText);

        // Strikes once, at the first command that starts with a word or after the first commit.
        private sealed class Fault
        {
            private Action? _strike;
            private string? _command;
            private bool _afterCommit;

            public bool Happened { get; private set; }

            public void Throw(Exception exception, string? command = null, bool afterCommit = false) =>
                (_strike, _command, _afterCommit) = (() => throw exception, command, afterCommit);

            public void Do(Action change, string command) => (_strike, _command) = (change, command);

            public void AtCommand(string text)
            {
                if (_command != null && text.TrimStart().StartsWith(_command)) Now();
            }

            public void AtCommit()
            {
                if (_afterCommit) Now();
            }

            private void Now()
            {
                if (_strike is not { } strike) return;
                _strike = null;
                Happened = true;
                strike();
            }
        }

        private sealed class FaultyCommands(Fault fault) : DbCommandInterceptor
        {
            public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
                DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
            {
                fault.AtCommand(command.CommandText);
                return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
            }

            public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
                DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
            {
                fault.AtCommand(command.CommandText);
                return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
            }
        }

        private sealed class FaultyCommit(Fault fault) : DbTransactionInterceptor
        {
            public override Task TransactionCommittedAsync(
                DbTransaction transaction, TransactionEndEventData eventData, CancellationToken cancellationToken = default)
            {
                fault.AtCommit();
                return Task.CompletedTask;
            }
        }
    }
}
