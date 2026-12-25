using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace LogisticsAPI.Tests
{
    // Every change of stock leaves a movement, every change names who made it, and every account has its own records.
    // The application's own sign-in on an isolated SQLite database.
    public class RecordKeepingTests : IDisposable
    {
        private const string Email = "made-up@example.test";
        private readonly SqliteConnection _connection = new("DataSource=:memory:");
        private readonly WebApplicationFactory<Program> _app;

        public RecordKeepingTests()
        {
            _connection.Open();
            _app = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Development");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll<DbContextOptions<ApplicationDbContext>>();
                    services.AddDbContext<ApplicationDbContext>(options => options.UseSqlite(_connection));
                });
            });
        }

        public void Dispose()
        {
            _app.Dispose();
            _connection.Dispose();
        }

        [Fact]
        public async Task SampleData_AgreesWithItself()
        {
            await RegisterAsync(Email);
            using var context = CreateContext();

            foreach (var order in await context.PurchaseOrders.IgnoreQueryFilters().Include(o => o.Items).ToListAsync())
            {
                Assert.Equal(order.Items.Sum(line => line.Quantity * line.UnitPrice), order.TotalAmount);
                Assert.Equal(order.Status == PurchaseOrderStatus.Delivered, order.DeliveredDate != null);
                var received = await context.StockMovements.IgnoreQueryFilters()
                    .Where(m => m.Reason == $"PO-{order.Id:D4} received").Select(m => m.Quantity).ToListAsync();
                Assert.Equal(order.Status == PurchaseOrderStatus.Delivered ? order.Items.Select(line => line.Quantity).Order() : [],
                    received.Order());
            }

            foreach (var item in await context.InventoryItems.IgnoreQueryFilters().ToListAsync())
            {
                // Back from today's quantity to the last count, or to the start. No step may go below zero.
                var stock = item.Quantity;
                foreach (var movement in await context.StockMovements.IgnoreQueryFilters()
                             .Where(m => m.InventoryItemId == item.Id).OrderByDescending(m => m.Timestamp).ToListAsync())
                {
                    if (movement.Type == "ADJUSTMENT")
                    {
                        Assert.Equal(movement.Quantity, stock);
                        break;
                    }
                    stock += movement.Type == "IN" ? -movement.Quantity : movement.Quantity;
                    Assert.True(stock >= 0, $"{item.SKU} had {stock}");
                }
            }
        }

        [Fact]
        public async Task ADelivery_AnEdit_AndAnImport_EachLeaveAMovement()
        {
            var client = await RegisterAsync(Email);
            var item = await CreateItemAsync(client, "NEW-1", 10);
            var order = await ReadIdAsync(await client.PostAsJsonAsync("/api/purchaseorder", new
            {
                supplierId = (await client.GetFromJsonAsync<JsonElement>("/api/supplier")).EnumerateArray().First().GetProperty("id").GetInt32(),
                items = new[] { new { inventoryItemId = item, quantity = 5, unitPrice = 2 } }
            }));
            foreach (var status in new[] { "Approved", "Shipped", "Delivered" })
                (await client.PutAsJsonAsync($"/api/purchaseorder/{order}/status", new { status })).EnsureSuccessStatusCode();
            (await client.PutAsJsonAsync($"/api/inventory/{item}", new { quantity = 12 })).EnsureSuccessStatusCode();
            (await client.PutAsJsonAsync($"/api/inventory/{item}", new { quantity = 12, name = "Renamed" })).EnsureSuccessStatusCode();
            await ImportAsync(client, "SKU,Name,Quantity,UnitPrice\nNEW-1,Renamed,9,1\n");
            await ImportAsync(client, "SKU,Name,Quantity,UnitPrice\nNEW-1,Renamed,9,2\n");

            // Its movements explain the stock, so an item that has any cannot be deleted.
            Assert.Equal(HttpStatusCode.BadRequest, (await client.DeleteAsync($"/api/inventory/{item}")).StatusCode);

            using var context = CreateContext();
            var movements = await context.StockMovements.IgnoreQueryFilters().Where(m => m.InventoryItemId == item)
                .OrderBy(m => m.Id).ToListAsync();
            Assert.Equal([("IN", 5, $"PO-{order:D4} received"), ("ADJUSTMENT", 12, "Quantity edited on the item"),
                ("ADJUSTMENT", 9, "CSV import")], movements.Select(m => (m.Type, m.Quantity, m.Reason)));
            Assert.Equal(9, (await context.InventoryItems.IgnoreQueryFilters().SingleAsync(i => i.Id == item)).Quantity);
            Assert.NotNull((await context.PurchaseOrders.IgnoreQueryFilters().SingleAsync(o => o.Id == order)).DeliveredDate);
        }

        [Fact]
        public async Task TheAuditHistory_NamesTheUserAndTheNewRecord()
        {
            var client = await RegisterAsync(Email);
            var item = await CreateItemAsync(client, "NEW-1", 10);

            using var history = JsonDocument.Parse(await client.GetStringAsync($"/api/auditlog/entity/InventoryItem/{item}"));
            var entry = Assert.Single(history.RootElement.EnumerateArray());
            Assert.Equal(("Create", Email), (entry.GetProperty("action").GetString(), entry.GetProperty("userId").GetString()));

            using var context = CreateContext();
            Assert.False(await context.AuditLogs.IgnoreQueryFilters().AnyAsync(a => a.EntityId == 0 || a.UserId == null));
        }

        [Fact]
        public async Task EachAccount_HasItsOwnRecords()
        {
            var first = await RegisterAsync(Email);
            var second = await RegisterAsync("other@example.test");
            var item = await CreateItemAsync(first, "NEW-1", 10);

            Assert.Equal(33, await CountItemsAsync(first));
            Assert.Equal(32, await CountItemsAsync(second));
            Assert.Equal(HttpStatusCode.NotFound, (await second.GetAsync($"/api/inventory/{item}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await second.DeleteAsync($"/api/inventory/{item}")).StatusCode);
            Assert.DoesNotContain(Email, await second.GetStringAsync("/api/auditlog"));

            // The same account finds its own records at the next sign-in.
            using var again = _app.CreateClient();
            await SignInAsync(again, "login", Email);
            Assert.Equal(33, await CountItemsAsync(again));
        }

        [Fact]
        public async Task ARefusedRegistration_LeavesNothingBehind()
        {
            using var client = _app.CreateClient();
            using var context = CreateContext();
            var before = await context.Tenants.CountAsync();

            var refused = await client.PostAsJsonAsync("/api/auth/register", new RegisterRequest { Email = Email, Password = "no-digit" });

            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Equal((before, 0), (await context.Tenants.CountAsync(), await context.Users.CountAsync()));
        }

        [Fact]
        public async Task TheDashboardsExport_CanBeImported_WithCategoryAndWarehouse()
        {
            const string header = "SKU,Name,Description,Category,Warehouse,Location,Quantity,UnitPrice\n";
            var client = await RegisterAsync(Email);
            var item = await CreateItemAsync(client, "NEW-1", 10);

            await ImportAsync(client, "\uFEFF" + header + "NEW-1,Item,,Electronics,Hazmat Bay,,10,1.5\nNEW-2,Other,,electronics,,A-1,3,2\n");

            using var context = CreateContext();
            var items = context.InventoryItems.IgnoreQueryFilters().Include(i => i.Category).Include(i => i.Warehouse);
            var changed = await items.SingleAsync(i => i.Id == item);
            var added = await items.SingleAsync(i => i.SKU == "NEW-2");
            Assert.Equal(("Electronics", "Hazmat Bay", changed.TenantId),
                (changed.Category!.Name, changed.Warehouse!.Name, changed.Category.TenantId));
            Assert.Equal(("Electronics", null, "A-1"), (added.Category!.Name, added.Warehouse?.Name, added.Location));

            using var refused = await PostCsvAsync(client, header + "NEW-3,Item,,Nowhere,,,1,1\n");
            Assert.Equal(HttpStatusCode.UnprocessableEntity, refused.StatusCode);
            Assert.Contains("There is no category named", await refused.Content.ReadAsStringAsync());
            Assert.Equal(34, await CountItemsAsync(client));
        }

        [Theory]
        [InlineData("mcb-arm-001")]
        [InlineData("MCB-ARM-001 ")]
        public async Task ASku_IsTheSameInAnyCase_AndWithSpacesAfterIt(string sku)
        {
            var client = await RegisterAsync(Email);

            using var refused = await client.PostAsJsonAsync("/api/inventory", new { sku, name = "Item", quantity = 1, unitPrice = 1 });
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Contains("already exists", await refused.Content.ReadAsStringAsync());

            await ImportAsync(client, $"SKU,Name,Quantity,UnitPrice\n{sku},Renamed,7,1\n");
            Assert.Equal(32, await CountItemsAsync(client));
            using var context = CreateContext();
            var renamed = await context.InventoryItems.IgnoreQueryFilters().SingleAsync(i => i.Name == "Renamed");
            Assert.Equal(("MCB-ARM-001", 7), (renamed.SKU, renamed.Quantity));
        }

        private async Task<HttpClient> RegisterAsync(string email)
        {
            var client = _app.CreateClient();
            await SignInAsync(client, "register", email);
            return client;
        }

        private static async Task SignInAsync(HttpClient client, string how, string email)
        {
            using var response = await client.PostAsJsonAsync($"/api/auth/{how}", new { email, password = "made-up-1" });
            response.EnsureSuccessStatusCode();
            client.DefaultRequestHeaders.Authorization = new("Bearer", (await response.Content.ReadFromJsonAsync<AuthResponse>())!.Token);
        }

        private static async Task<int> CreateItemAsync(HttpClient client, string sku, int quantity) =>
            await ReadIdAsync(await client.PostAsJsonAsync("/api/inventory", new { sku, name = "Item", quantity, unitPrice = 1 }));

        private static async Task<int> ReadIdAsync(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        }

        private static async Task<int> CountItemsAsync(HttpClient client) =>
            (await client.GetFromJsonAsync<JsonElement>("/api/inventory")).GetProperty("totalCount").GetInt32();

        private static async Task ImportAsync(HttpClient client, string csv)
        {
            using var response = await PostCsvAsync(client, csv);
            Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
        }

        private static Task<HttpResponseMessage> PostCsvAsync(HttpClient client, string csv) =>
            client.PostAsync("/api/import/inventory", new MultipartFormDataContent
            {
                { new ByteArrayContent(Encoding.UTF8.GetBytes(csv)), "file", "items.csv" }
            });

        private ApplicationDbContext CreateContext() =>
            new(new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(_connection).Options);
    }
}
