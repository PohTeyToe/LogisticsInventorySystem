using System.Net;
using System.Net.Http.Json;
using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace LogisticsAPI.Tests
{
    // All account values here are synthetic markers. Uses an isolated SQLite database.
    public class AuditLogAccessTests : IDisposable
    {
        private const string Marker = "SYNTHETIC-SECRET";
        private readonly SqliteConnection _connection = new("DataSource=:memory:");

        public AuditLogAccessTests()
        {
            _connection.Open();
            using var context = CreateContext();
            context.Database.EnsureCreated();

            // Prevent the application startup seeder from adding sample inventory.
            context.Categories.Add(new Category { Name = "Test" });
            context.SaveChanges();
        }

        public void Dispose() => _connection.Dispose();

        [Theory]
        [InlineData("/api/auditlog")]
        [InlineData("/api/auditlog/entity/InventoryItem/1")]
        public async Task SignedOutCaller_IsRefused(string url)
        {
            await AddOldRowAsync(nameof(InventoryItem), entityId: 1);
            using var factory = new CustomWebAppFactory();
            using var app = CreateApp(factory, signedIn: false);
            using var client = CreateClient(app);

            using var response = await client.GetAsync(url);

            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
            Assert.DoesNotContain(Marker, await response.Content.ReadAsStringAsync());
        }

        [Fact]
        public async Task SignedInCaller_StillReadsStockHistory()
        {
            await AddOldRowAsync(nameof(InventoryItem), entityId: 1);
            using var factory = new CustomWebAppFactory();
            using var app = CreateApp(factory, signedIn: true);
            using var client = CreateClient(app);

            var page = await client.GetFromJsonAsync<PaginatedAuditLogResponse>("/api/auditlog?entityType=InventoryItem");
            Assert.Equal(1, page!.TotalCount);
            Assert.Contains(Marker, Assert.Single(page.Items).Changes);

            var history = await client.GetFromJsonAsync<List<AuditLogResponse>>("/api/auditlog/entity/InventoryItem/1");
            Assert.Single(history!);
        }

        [Theory]
        [InlineData("ApplicationUser")]
        [InlineData("IdentityRole")]
        [InlineData("IdentityUserToken`1")]
        [InlineData("Tenant")]
        public async Task OldAccountRows_AreNotReturned(string entityType)
        {
            await AddOldRowAsync(entityType, entityId: 0);
            using var factory = new CustomWebAppFactory();
            using var app = CreateApp(factory, signedIn: true);
            using var client = CreateClient(app);
            var type = Uri.EscapeDataString(entityType);

            foreach (var url in new[] { "/api/auditlog", $"/api/auditlog?entityType={type}", $"/api/auditlog/entity/{type}/0" })
                Assert.DoesNotContain(Marker, await client.GetStringAsync(url));

            // Hidden rows must not leave a gap in the count.
            var page = await client.GetFromJsonAsync<PaginatedAuditLogResponse>("/api/auditlog");
            Assert.Equal(nameof(Category), Assert.Single(page!.Items).EntityType);
            Assert.Equal(1, page.TotalCount);
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public async Task NewAccountChanges_AreNotRecorded(bool useAsync)
        {
            using var context = CreateContext();
            var user = new ApplicationUser { UserName = "synthetic-user", PasswordHash = Marker, RefreshToken = Marker };
            context.Users.Add(user);
            context.Roles.Add(new IdentityRole(Marker));
            context.UserTokens.Add(new IdentityUserToken<string> { UserId = user.Id, LoginProvider = "test", Name = "test", Value = Marker });
            context.Tenants.Add(new Tenant { Name = "Synthetic", ConnectionString = Marker });
            context.InventoryItems.Add(new InventoryItem { SKU = "ACC-001", Name = "Widget" });
            Assert.Equal(5, useAsync ? await context.SaveChangesAsync() : context.SaveChanges());

            user.RefreshToken = Marker + "-2";
            Assert.Equal(1, useAsync ? await context.SaveChangesAsync() : context.SaveChanges());

            // Reads the stored rows directly, because the normal query hides account types.
            using var check = CreateContext();
            var audits = await check.AuditLogs.IgnoreQueryFilters().OrderBy(a => a.Id).ToListAsync();
            Assert.Equal(new[] { nameof(Category), nameof(InventoryItem) }, audits.Select(a => a.EntityType));
            Assert.DoesNotContain(audits, a => a.Changes!.Contains(Marker));
        }

        private ApplicationDbContext CreateContext() =>
            new(new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(_connection).Options);

        private async Task AddOldRowAsync(string entityType, int entityId)
        {
            using var context = CreateContext();
            context.AuditLogs.Add(new AuditLog
            {
                EntityType = entityType,
                EntityId = entityId,
                Action = "Create",
                Changes = $"{{\"Value\":\"{Marker}\"}}",
                TenantId = 1
            });
            await context.SaveChangesAsync();
        }

        // Signed out uses the application's own token check instead of the test sign-in.
        private WebApplicationFactory<Program> CreateApp(CustomWebAppFactory factory, bool signedIn) =>
            factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll<DbContextOptions<ApplicationDbContext>>();
                services.AddDbContext<ApplicationDbContext>(options => options.UseSqlite(_connection));
                if (signedIn) return;
                services.PostConfigureAll<AuthenticationOptions>(options =>
                {
                    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
                    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
                });
            }));

        private static HttpClient CreateClient(WebApplicationFactory<Program> app)
        {
            var client = app.CreateClient();
            client.DefaultRequestHeaders.Add("X-Tenant-Id", "1");
            return client;
        }
    }
}
