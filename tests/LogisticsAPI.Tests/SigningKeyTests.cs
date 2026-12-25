using System.Net;
using System.Net.Http.Json;
using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace LogisticsAPI.Tests
{
    public class SigningKeyTests
    {
        [Theory]
        [InlineData("Production")]
        [InlineData("Staging")]
        public void WithoutAKey_OnlyDevelopmentStarts(string environment)
        {
            using var app = CreateApp(environment, key: null);

            var error = Assert.ThrowsAny<Exception>(() => app.CreateClient());

            Assert.Contains("Jwt__Secret", error.Message);
        }

        [Theory]
        [InlineData("Production", "made-up-private-key-of-32-chars.")]
        [InlineData("Development", null)]
        public async Task WithAKey_OrInDevelopment_SignsIn(string environment, string? key)
        {
            using var app = CreateApp(environment, key);
            using var client = app.CreateClient();

            using var response = await client.PostAsJsonAsync("/api/auth/register",
                new RegisterRequest { Email = "made-up@example.test", Password = "made-up-1" });

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var login = await response.Content.ReadFromJsonAsync<AuthResponse>();
            client.DefaultRequestHeaders.Authorization = new("Bearer", login!.Token);
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/inventory")).StatusCode);
            using var renewed = await client.PostAsJsonAsync("/api/auth/refresh",
                new RefreshRequest { Token = login.Token, RefreshToken = login.RefreshToken });
            Assert.Equal(HttpStatusCode.OK, renewed.StatusCode);
        }

        // The application's own sign-in, not the test one. Only the database is replaced.
        private static WebApplicationFactory<Program> CreateApp(string environment, string? key)
        {
            var database = Guid.NewGuid().ToString();
            return new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment(environment);
                if (key != null) builder.UseSetting("Jwt:Secret", key);
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll<DbContextOptions<ApplicationDbContext>>();
                    services.AddDbContext<ApplicationDbContext>(options => options.UseInMemoryDatabase(database)
                        .ConfigureWarnings(warnings => warnings.Ignore(InMemoryEventId.TransactionIgnoredWarning)));
                });
            });
        }
    }
}
