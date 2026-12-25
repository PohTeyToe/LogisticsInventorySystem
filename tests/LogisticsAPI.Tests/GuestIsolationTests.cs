using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LogisticsAPI.Data;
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
    // What one guest can do to another, or to the server. The application's own sign-in on isolated SQLite databases.
    public class GuestIsolationTests : IDisposable
    {
        private readonly SqliteConnection _database = new("DataSource=:memory:");
        private readonly SqliteConnection _emptyDatabase = new("DataSource=:memory:");

        public GuestIsolationTests()
        {
            _database.Open();
            _emptyDatabase.Open();
        }

        public void Dispose()
        {
            _database.Dispose();
            _emptyDatabase.Dispose();
        }

        [Fact]
        public async Task AProperty_CannotPointAtAnotherGuestsOwner()
        {
            using var app = CreateApp(_database);
            var (a, _, _) = await StartGuestAsync(app);
            var (b, _, _) = await StartGuestAsync(app);
            var theirs = await IdAsync(await a.PostAsJsonAsync("/api/properties/owners", new { firstName = "A", lastName = "Owner" }));
            var own = await IdAsync(await b.PostAsJsonAsync("/api/properties/owners", new { firstName = "B", lastName = "Owner" }));

            await AssertRefusedAsync("Owner not found.",
                await b.PostAsJsonAsync("/api/properties", new { propertyCode = "P1", name = "Cabin", propertyOwnerId = theirs }));

            var created = await b.PostAsJsonAsync("/api/properties", new { propertyCode = "P1", name = "Cabin", propertyOwnerId = own });
            var property = await IdAsync(created);
            await AssertRefusedAsync("Owner not found.",
                await b.PutAsJsonAsync($"/api/properties/{property}", new { name = "Changed", propertyOwnerId = theirs }));

            using var context = CreateContext(_database);
            var stored = await context.Properties.IgnoreQueryFilters().SingleAsync();
            Assert.Equal(("Cabin", (int?)own), (stored.Name, stored.PropertyOwnerId));
        }

        [Fact]
        public async Task AnItem_CannotPointAtAnotherGuestsCategoryOrWarehouse()
        {
            using var app = CreateApp(_database);
            var (a, _, _) = await StartGuestAsync(app);
            var (b, _, _) = await StartGuestAsync(app);
            var category = await FirstIdAsync(a, "/api/category");
            var warehouse = await FirstIdAsync(a, "/api/warehouse");
            var ownItem = (await b.GetFromJsonAsync<JsonElement>("/api/inventory")).GetProperty("items")[0].GetProperty("id").GetInt32();

            await AssertRefusedAsync("Category not found.",
                await b.PostAsJsonAsync("/api/inventory", new { sku = "X-1", name = "X", categoryId = category }));
            await AssertRefusedAsync("Warehouse not found.",
                await b.PostAsJsonAsync("/api/inventory", new { sku = "X-1", name = "X", warehouseId = warehouse }));
            await AssertRefusedAsync("Category not found.",
                await b.PutAsJsonAsync($"/api/inventory/{ownItem}", new { categoryId = category }));
            await AssertRefusedAsync("Warehouse not found.",
                await b.PutAsJsonAsync($"/api/inventory/{ownItem}", new { warehouseId = warehouse }));

            var created = await b.PostAsJsonAsync("/api/inventory", new
            {
                sku = "X-1", name = "X",
                categoryId = await FirstIdAsync(b, "/api/category"), warehouseId = await FirstIdAsync(b, "/api/warehouse")
            });
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        }

        [Fact]
        public async Task ACopyThatCannotBeDeleted_StaysWhole_AndStopsNobody()
        {
            using var app = CreateApp(_database);
            var (_, _, stuck) = await StartGuestAsync(app);
            var (_, _, other) = await StartGuestAsync(app);
            var (_, _, current) = await StartGuestAsync(app);
            using (var context = CreateContext(_database))
            {
                // Put straight into the database, because the API refuses it.
                var owner = new PropertyOwner { FirstName = "A", LastName = "Owner", TenantId = stuck };
                context.Properties.Add(new Property { PropertyCode = "P1", Name = "Cabin", TenantId = current, Owner = owner });
                await context.SaveChangesAsync();
                await context.Tenants.Where(t => t.Id == stuck || t.Id == other)
                    .ExecuteUpdateAsync(set => set.SetProperty(t => t.CreatedAt, DateTime.UtcNow.AddHours(-5)));
            }

            var (next, _, _) = await StartGuestAsync(app);
            await StartGuestAsync(app);

            Assert.Equal(HttpStatusCode.OK, (await next.GetAsync("/api/inventory")).StatusCode);
            using var check = CreateContext(_database);
            Assert.False(await check.Tenants.AnyAsync(t => t.Id == other));
            Assert.False(await check.Suppliers.IgnoreQueryFilters().AnyAsync(s => s.TenantId == other));
            check.SetTenantId(stuck);
            Assert.True(await check.Tenants.AnyAsync(t => t.Id == stuck));
            Assert.Equal((32, 5, 6, 26), (await check.InventoryItems.CountAsync(), await check.Suppliers.CountAsync(),
                await check.PurchaseOrders.CountAsync(), await check.StockMovements.CountAsync()));
        }

        [Fact]
        public async Task AnOldPass_DoesNotOpenTheCopyThatGotItsNumberLater()
        {
            string oldToken;
            int oldNumber;
            using (var app = CreateApp(_database))
            {
                (_, oldToken, oldNumber) = await StartGuestAsync(app);
            }

            // Same key, same data: the pass still works.
            using (var app = CreateApp(_database))
            {
                using var client = WithToken(app, oldToken);
                Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/inventory")).StatusCode);
                Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/hubs/inventory/negotiate?negotiateVersion=1", null)).StatusCode);
            }

            // Same key, empty database: another visitor gets the same number.
            using (var app = CreateApp(_emptyDatabase))
            {
                var (_, _, number) = await StartGuestAsync(app);
                Assert.Equal(oldNumber, number);
                using var client = WithToken(app, oldToken);
                Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/inventory")).StatusCode);
                Assert.Equal(HttpStatusCode.Unauthorized,
                    (await client.PostAsync("/hubs/inventory/negotiate?negotiateVersion=1", null)).StatusCode);
            }
        }

        [Fact]
        public async Task AnOldAccountsPass_DoesNotOpenTheCopyThatGotItsNumberLater()
        {
            string oldToken;
            int oldNumber;
            using (var app = CreateApp(_database))
            {
                (oldToken, oldNumber) = await RegisterAsync(app, "first@example.test");
            }

            // Same key, same data: the pass still works.
            using (var app = CreateApp(_database))
            {
                using var client = WithToken(app, oldToken);
                Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/inventory")).StatusCode);
            }

            // Same key, empty database: another account gets the same number.
            using (var app = CreateApp(_emptyDatabase))
            {
                var (_, number) = await RegisterAsync(app, "second@example.test");
                Assert.Equal(oldNumber, number);
                using var client = WithToken(app, oldToken);
                Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/inventory")).StatusCode);
                Assert.Equal(HttpStatusCode.Unauthorized,
                    (await client.PostAsync("/hubs/inventory/negotiate?negotiateVersion=1", null)).StatusCode);
            }
        }

        private const string InventoryHeader = "SKU,Name,Quantity,UnitPrice\n";
        private const string ReservationHeader = "Confirmation Code,Guest Name,Check-In,Check-Out,Nights,Listing,Nightly Rate,Cleaning Fee,Service Fee,Total Payout,Booking Source\n";

        [Theory]
        [InlineData("/api/import/inventory?validateOnly=true", InventoryHeader)]
        [InlineData("/api/import/inventory", InventoryHeader)]
        [InlineData("/api/reservations/upload", ReservationHeader)]
        public async Task AnUpload_IsRefusedAboveTheSizeAndRowLimits(string url, string header)
        {
            using var app = CreateApp(_database);
            var (client, _, tenant) = await StartGuestAsync(app);
            string Rows(int count) => header + string.Concat(Enumerable.Range(1, count).Select(i => header == InventoryHeader
                ? $"N-{i},Item,1,1.00\n" : $"C-{i},Guest,2026-01-01,2026-01-03,2,Cabin,100,20,5,215,Web\n"));

            await AssertRefusedAsync("The file is larger than 1 MB. Split it into smaller files.",
                await UploadAsync(client, url, header + new string('x', 1_010_001)), HttpStatusCode.RequestEntityTooLarge);
            await AssertRefusedAsync("The file has more than 2,000 rows. Split it into smaller files.",
                await UploadAsync(client, url, Rows(2001)));
            using (var context = CreateContext(_database))
            {
                context.SetTenantId(tenant);
                Assert.Equal((32, 0), (await context.InventoryItems.CountAsync(), await context.Reservations.CountAsync()));
            }

            Assert.Equal(HttpStatusCode.OK, (await UploadAsync(client, url, Rows(2000))).StatusCode);
        }

        [Fact]
        public async Task AGuest_CannotFillTheServerWithManyUploads()
        {
            using var app = CreateApp(_database);
            var (client, _, tenant) = await StartGuestAsync(app);
            using (var context = CreateContext(_database))
            {
                context.SetTenantId(tenant);
                context.Reservations.AddRange(Enumerable.Range(1, 10_000)
                    .Select(i => new Reservation { ConfirmationCode = $"C-{i}", TenantId = tenant }));
                await context.SaveChangesAsync();
            }

            foreach (var (url, header) in new[] { ("/api/import/inventory", InventoryHeader), ("/api/reservations/upload", ReservationHeader) })
                await AssertRefusedAsync("This demo is full. It keeps at most 10,000 items, stock movements and reservations.",
                    await UploadAsync(client, url, header));
        }

        private static async Task<HttpResponseMessage> UploadAsync(HttpClient client, string url, string csv)
        {
            using var form = new MultipartFormDataContent();
            form.Add(new ByteArrayContent(Encoding.UTF8.GetBytes(csv)), "file", "rows.csv");
            return await client.PostAsync(url, form);
        }

        private static async Task AssertRefusedAsync(string reason, HttpResponseMessage response,
            HttpStatusCode status = HttpStatusCode.BadRequest)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(status == response.StatusCode, $"{(int)response.StatusCode}: {body[..Math.Min(200, body.Length)]}");
            Assert.Equal(reason, JsonSerializer.Deserialize<string>(body));
        }

        private static async Task<int> IdAsync(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        }

        private static async Task<int> FirstIdAsync(HttpClient client, string url) =>
            (await client.GetFromJsonAsync<JsonElement>(url))[0].GetProperty("id").GetInt32();

        private static async Task<(HttpClient Client, string Token, int TenantId)> StartGuestAsync(WebApplicationFactory<Program> app)
        {
            using var starter = app.CreateClient();
            using var response = await starter.PostAsync("/api/auth/guest", null);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var guest = await response.Content.ReadFromJsonAsync<JsonElement>();
            var token = guest.GetProperty("token").GetString()!;
            return (WithToken(app, token), token, guest.GetProperty("tenantId").GetInt32());
        }

        private static async Task<(string Token, int TenantId)> RegisterAsync(WebApplicationFactory<Program> app, string email)
        {
            using var client = app.CreateClient();
            using var response = await client.PostAsJsonAsync("/api/auth/register", new { email, password = "made-up-1" });
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var account = await response.Content.ReadFromJsonAsync<JsonElement>();
            return (account.GetProperty("token").GetString()!, account.GetProperty("tenantId").GetInt32());
        }

        private static HttpClient WithToken(WebApplicationFactory<Program> app, string token)
        {
            var client = app.CreateClient();
            client.DefaultRequestHeaders.Authorization = new("Bearer", token);
            return client;
        }

        private static ApplicationDbContext CreateContext(SqliteConnection database) =>
            new(new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(database).Options);

        private static WebApplicationFactory<Program> CreateApp(SqliteConnection database) =>
            new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Development");
                builder.UseSetting("Jwt:Secret", "made-up-private-key-of-32-chars.");
                builder.UseSetting("Demo:GuestAccess", "true");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll<DbContextOptions<ApplicationDbContext>>();
                    services.AddDbContext<ApplicationDbContext>(options => options.UseSqlite(database));
                });
            });
    }
}
