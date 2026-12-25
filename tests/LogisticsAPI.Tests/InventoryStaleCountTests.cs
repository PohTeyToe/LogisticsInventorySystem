using System.Net;
using System.Net.Http.Json;
using LogisticsAPI.Data;
using LogisticsAPI.Models;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace LogisticsAPI.Tests
{
    // A typed count replaces the stored one. When the caller says which stock it was based on,
    // the API must refuse it once that stock has moved. Real pipeline on real SQLite.
    public class InventoryStaleCountTests : IDisposable
    {
        private const int ItemId = 41;

        private readonly SqliteConnection _connection = new("DataSource=:memory:");
        private readonly CustomWebAppFactory _factory = new();
        private readonly WebApplicationFactory<Program> _app;
        private readonly HttpClient _client;

        public InventoryStaleCountTests()
        {
            _connection.Open();
            using (var context = CreateContext())
            {
                context.Database.EnsureCreated();

                // Prevent the application startup seeder from adding sample inventory.
                context.Categories.Add(new Category { Name = "Test" });
                context.InventoryItems.Add(new InventoryItem { Id = ItemId, SKU = "SYN-041", Name = "Widget", Quantity = 100 });
                context.SaveChanges();
            }

            _app = _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll<DbContextOptions<ApplicationDbContext>>();
                services.AddDbContext<ApplicationDbContext>(options => options.UseSqlite(_connection));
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
        public async Task CountBasedOnOldStock_IsRefusedHoweverOftenItIsSent()
        {
            await ShipAsync(60);

            for (var attempt = 0; attempt < 2; attempt++)
            {
                var refused = await SaveAsync(new { Name = "Renamed", Quantity = 105, ExpectedQuantity = 100 });
                Assert.Equal(("Widget", 40), await StoredAsync());
                Assert.Equal(HttpStatusCode.Conflict, refused);
            }

            // The person has now seen 40 and still wants 105.
            var chosen = await SaveAsync(new { Name = "Renamed", Quantity = 105, ExpectedQuantity = 40 });
            Assert.Equal(("Renamed", 105), await StoredAsync());
            Assert.Equal(HttpStatusCode.OK, chosen);
        }

        [Fact]
        public async Task TwoPeopleCountingFromTheSameStock_TheSecondIsRefused()
        {
            Assert.Equal(HttpStatusCode.OK, await SaveAsync(new { Quantity = 90, ExpectedQuantity = 100 }));

            var second = await SaveAsync(new { Quantity = 95, ExpectedQuantity = 100 });

            Assert.Equal(("Widget", 90), await StoredAsync());
            Assert.Equal(HttpStatusCode.Conflict, second);
        }

        // The rest guards what must not change.

        [Fact]
        public async Task CountBasedOnTheCurrentStock_IsSaved()
        {
            var status = await SaveAsync(new { Quantity = 0, ExpectedQuantity = 100 });

            Assert.Equal(("Widget", 0), await StoredAsync());
            Assert.Equal(HttpStatusCode.OK, status);
        }

        [Fact]
        public async Task OlderClient_WithoutTheExpectedStock_StillReplacesTheCount()
        {
            await ShipAsync(60);

            var status = await SaveAsync(new { Quantity = 105 });

            Assert.Equal(("Widget", 105), await StoredAsync());
            Assert.Equal(HttpStatusCode.OK, status);
        }

        [Fact]
        public async Task EditWithoutACount_KeepsStockThatMovedMeanwhile()
        {
            await ShipAsync(60);

            var status = await SaveAsync(new { Name = "Renamed", Quantity = (int?)null, ExpectedQuantity = (int?)null });

            Assert.Equal(("Renamed", 40), await StoredAsync());
            Assert.Equal(HttpStatusCode.OK, status);
        }

        private async Task ShipAsync(int quantity)
        {
            using var response = await _client.PostAsJsonAsync("/api/StockMovement",
                new { InventoryItemId = ItemId, Type = "OUT", Quantity = quantity });
            response.EnsureSuccessStatusCode();
        }

        private async Task<HttpStatusCode> SaveAsync(object changes)
        {
            using var response = await _client.PutAsJsonAsync($"/api/Inventory/{ItemId}", changes);
            return response.StatusCode;
        }

        private async Task<(string Name, int Quantity)> StoredAsync()
        {
            using var context = CreateContext();
            var item = await context.InventoryItems.SingleAsync();
            return (item.Name, item.Quantity);
        }

        private ApplicationDbContext CreateContext() =>
            new(new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(_connection).Options);
    }
}
