using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace LogisticsAPI.Tests
{
    // The application's own sign-in on an isolated SQLite database.
    public class GuestAccessTests : IDisposable
    {
        private readonly SqliteConnection _connection = new("DataSource=:memory:");

        public GuestAccessTests() => _connection.Open();
        public void Dispose() => _connection.Dispose();

        [Fact]
        public async Task GuestAccess_IsOffByDefault()
        {
            using var app = CreateApp(guestAccess: false);
            using var client = app.CreateClient();

            Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsync("/api/auth/guest", null)).StatusCode);
        }

        [Fact]
        public async Task Guest_CanUseTheApp_ButNotTheAuditHistory()
        {
            using var app = CreateApp();
            var (client, token, _) = await StartGuestAsync(app);

            foreach (var url in new[] { "/api/inventory", "/api/warehouse", "/api/purchaseorder", "/api/stockmovement",
                                        "/api/report/valuation", "/api/report/low-stock", "/api/supplier", "/api/category" })
            {
                var body = await client.GetStringAsync(url);
                Assert.True(body.Length > 100, url);
                Assert.DoesNotMatch(@"@(?!([a-z-]+\.)?example\.com)", body); // Only made-up addresses.
            }

            foreach (var url in new[] { "/api/auditlog", "/api/auditlog/entity/Supplier/1" })
                Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(url)).StatusCode);

            // Nothing to renew: the token belongs to no account.
            var renewal = await client.PostAsJsonAsync("/api/auth/refresh", new RefreshRequest { Token = token, RefreshToken = "x" });
            Assert.Equal(HttpStatusCode.Unauthorized, renewal.StatusCode);
        }

        // /swagger sends the token only where the documentation asks for it.
        [Fact]
        public async Task Documentation_AsksForTheTokenExactlyWhereTheApiDoes()
        {
            using var app = CreateApp();
            using var client = app.CreateClient();
            var document = await client.GetFromJsonAsync<JsonElement>("/swagger/v1/swagger.json");
            Assert.Equal("bearer", document.GetProperty("components").GetProperty("securitySchemes")
                .GetProperty("Bearer").GetProperty("scheme").GetString());

            var asked = 0;
            foreach (var path in document.GetProperty("paths").EnumerateObject())
                foreach (var operation in path.Value.EnumerateObject())
                {
                    var asks = operation.Value.TryGetProperty("security", out var security)
                        && security[0].TryGetProperty("Bearer", out _);
                    using var request = new HttpRequestMessage(new(operation.Name.ToUpperInvariant()),
                        System.Text.RegularExpressions.Regex.Replace(path.Name, "{.*?}", "1"));
                    using var answer = await client.SendAsync(request); // Without a token.
                    Assert.True(asks == (answer.StatusCode == HttpStatusCode.Unauthorized), $"{request} {answer.StatusCode}");
                    if (asks) asked++;
                }
            Assert.True(asked > 30, $"{asked}");
        }

        [Fact]
        public async Task Guests_AreKeptApartFromEachOtherAndFromAccounts()
        {
            using var app = CreateApp();
            var (first, _, firstTenant) = await StartGuestAsync(app);
            var (second, _, secondTenant) = await StartGuestAsync(app);
            using var account = app.CreateClient();
            var signIn = await account.PostAsJsonAsync("/api/auth/register",
                new RegisterRequest { Email = "made-up@example.test", Password = "made-up-1" });
            account.DefaultRequestHeaders.Authorization =
                new("Bearer", (await signIn.Content.ReadFromJsonAsync<AuthResponse>())!.Token);
            Assert.NotEqual(firstTenant, secondTenant);

            // The same new SKU works for both guests, and each sees only their own.
            foreach (var guest in new[] { first, second })
            {
                var created = await guest.PostAsJsonAsync("/api/inventory", new { sku = "NEW-001", name = "Guest item", quantity = 1 });
                Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            }
            Assert.Equal(33, await CountItemsAsync(first));
            Assert.Equal(33, await CountItemsAsync(second));
            Assert.Equal(32, await CountItemsAsync(account));

            // Neither another record's id nor another tenant's number opens someone else's data.
            var theirs = await IdOfFirstItemAsync(account);
            Assert.Equal(HttpStatusCode.NotFound, (await first.GetAsync($"/api/inventory/{theirs}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await first.DeleteAsync($"/api/inventory/{theirs}")).StatusCode);
            first.DefaultRequestHeaders.Add("X-Tenant-Id", "1");
            Assert.Equal(HttpStatusCode.Forbidden, (await first.GetAsync("/api/inventory")).StatusCode);

            Assert.Equal(HttpStatusCode.OK, (await account.GetAsync("/api/auditlog")).StatusCode);
        }

        [Fact]
        public async Task ExpiredGuests_AreDeleted_AndOthersStay()
        {
            using var app = CreateApp();
            var (_, _, expired) = await StartGuestAsync(app);
            var (current, _, _) = await StartGuestAsync(app);
            using (var context = CreateContext())
                await context.Tenants.Where(t => t.Id == expired)
                    .ExecuteUpdateAsync(set => set.SetProperty(t => t.CreatedAt, DateTime.UtcNow.AddHours(-5)));

            await StartGuestAsync(app);

            using var check = CreateContext();
            Assert.False(await check.Tenants.AnyAsync(t => t.Id == expired));
            Assert.Equal(1 + 2, await check.Suppliers.IgnoreQueryFilters().Select(s => s.TenantId).Distinct().CountAsync());
            Assert.False(await check.AuditLogs.IgnoreQueryFilters().AnyAsync(a => a.TenantId == expired));
            Assert.Equal(3 * 6, await check.PurchaseOrders.IgnoreQueryFilters().CountAsync());
            Assert.Equal(await check.PurchaseOrderItems.CountAsync(o => o.PurchaseOrder!.TenantId == 1),
                await check.PurchaseOrderItems.IgnoreQueryFilters().CountAsync() / 3);
            Assert.Equal(32, await CountItemsAsync(current));
        }

        [Fact]
        public async Task TooManyOpenGuests_AreRefusedWithoutHarmToTheOthers()
        {
            using var app = CreateApp();
            var (current, _, _) = await StartGuestAsync(app);
            using (var context = CreateContext())
            {
                for (var i = 1; i < GuestWorkspace.MaxOpen; i++) context.Tenants.Add(new Tenant { Name = GuestWorkspace.TenantName });
                await context.SaveChangesAsync();
            }

            using var client = app.CreateClient();
            Assert.Equal(HttpStatusCode.ServiceUnavailable, (await client.PostAsync("/api/auth/guest", null)).StatusCode);
            Assert.Equal(32, await CountItemsAsync(current));
        }

        [Fact]
        public async Task RequestLimits_AreCountedPerVisitor()
        {
            using var app = CreateApp();
            async Task<HttpStatusCode> StartFrom(string address)
            {
                using var client = app.CreateClient();
                client.DefaultRequestHeaders.Add("CF-Connecting-IP", address);
                return (await client.PostAsync("/api/auth/guest", null)).StatusCode;
            }

            for (var i = 0; i < 10; i++) Assert.Equal(HttpStatusCode.OK, await StartFrom("192.0.2.1"));
            Assert.Equal(HttpStatusCode.TooManyRequests, await StartFrom("192.0.2.1"));
            Assert.Equal(HttpStatusCode.OK, await StartFrom("192.0.2.2"));
        }

        [Theory]
        [InlineData("https://logistics-dashboard-pi.vercel.app", true)]
        [InlineData("https://someone-else.vercel.app", false)]
        public async Task OnlyTheDashboardsAddress_MayCallFromABrowser(string origin, bool allowed)
        {
            using var app = CreateApp();
            using var client = app.CreateClient();
            client.DefaultRequestHeaders.Add("Origin", origin);

            using var response = await client.GetAsync("/api/health");

            Assert.Equal(allowed, response.Headers.Contains("Access-Control-Allow-Origin"));
        }

        private static async Task<(HttpClient Client, string Token, int TenantId)> StartGuestAsync(WebApplicationFactory<Program> app)
        {
            var client = app.CreateClient();
            using var response = await client.PostAsync("/api/auth/guest", null);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var guest = await response.Content.ReadFromJsonAsync<JsonElement>();
            var token = guest.GetProperty("token").GetString()!;
            client.DefaultRequestHeaders.Authorization = new("Bearer", token);
            return (client, token, guest.GetProperty("tenantId").GetInt32());
        }

        private static async Task<int> CountItemsAsync(HttpClient client) =>
            (await client.GetFromJsonAsync<JsonElement>("/api/inventory")).GetProperty("totalCount").GetInt32();

        private static async Task<int> IdOfFirstItemAsync(HttpClient client) =>
            (await client.GetFromJsonAsync<JsonElement>("/api/inventory")).GetProperty("items")[0].GetProperty("id").GetInt32();

        private ApplicationDbContext CreateContext() =>
            new(new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(_connection).Options);

        private WebApplicationFactory<Program> CreateApp(bool guestAccess = true) =>
            new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Development");
                builder.UseSetting("Demo:GuestAccess", guestAccess.ToString());
                builder.UseSetting("RateLimit:ClientAddressHeader", "CF-Connecting-IP");
                builder.ConfigureServices(services =>
                {
                    services.ReplaceDatabase(options => options.UseSqlite(_connection));
                });
            });
    }
}
