using System.Net;
using System.Net.Http.Json;
using System.Text.RegularExpressions;
using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace LogisticsAPI.Tests
{
    // Every key here is made up, except the development key that already stands in the source code.
    public class SigningKeyTests
    {
        private const string InTheSource = "dev-jwt-secret-key-min-32-chars!!";
        private const string Private = "made-up-private-key-of-32-chars.";

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        [InlineData("                                        ")]
        [InlineData("made-up-private-key-of-31-chars")]
        [InlineData("tiny-key                                ")]
        [InlineData(InTheSource)]
        [InlineData(" " + InTheSource + "\n")]
        [InlineData("'" + InTheSource + "'")]
        public void Production_WithABadKey_DoesNotStart(string? key)
        {
            using var app = CreateApp("Production", key);

            var error = Assert.ThrowsAny<Exception>(() => app.CreateClient());

            Assert.Contains("Jwt__Secret", error.Message);
            if (!string.IsNullOrWhiteSpace(key)) Assert.DoesNotContain(key.Trim(), error.ToString());
        }

        [Fact]
        public async Task Production_WithAPrivateKey_StartsAndSignsIn()
        {
            using var app = CreateApp("Production", Private);

            await AssertSignsInAsync(app);
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        public async Task Development_NeedsNoKey(string? key)
        {
            using var app = CreateApp("Development", key);

            await AssertSignsInAsync(app);
        }

        // The settings files are in the source code too, whatever value they hold, and also when Production does not load them.
        [Theory]
        [InlineData("appsettings.json", null, false)]
        [InlineData("appsettings.json", Private, false)]
        [InlineData("appsettings.json", "another-made-up-private-key-of-41-chars..", true)]
        [InlineData("appsettings.Production.json", null, false)]
        [InlineData("appsettings.Development.json", Private, false)]
        public void Production_RefusesTheValueInASettingsFile(string file, string? key, bool starts)
        {
            using var folder = new TemporaryFolder();
            File.WriteAllText(Path.Combine(folder.Path, file), $"{{\"Jwt\":{{\"Secret\":\"{Private}\"}}}}");
            using var app = CreateApp("Production", key, folder.Path);

            var error = Record.Exception(() => app.CreateClient());

            Assert.Equal(starts, error == null);
            if (!starts) Assert.Contains("Jwt__Secret", error!.Message);
            Assert.DoesNotContain(Private, error?.ToString() ?? "");
        }

        // The key must be read in one place, and a new public value must not slip in beside it.
        [Fact]
        public void DevelopmentKey_StandsInOneSourceFile()
        {
            var files = Directory.GetFiles(SourceFolder(), "*.cs", SearchOption.AllDirectories)
                .Where(file => !Regex.IsMatch(file, @"[\\/](bin|obj)[\\/]") && File.ReadAllText(file).Contains(InTheSource));

            Assert.Equal("SigningKey.cs", Path.GetFileName(Assert.Single(files)));
        }

        private static async Task AssertSignsInAsync(WebApplicationFactory<Program> app)
        {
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
        private static WebApplicationFactory<Program> CreateApp(string environment, string? key, string? folder = null)
        {
            var database = Guid.NewGuid().ToString();
            return new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment(environment);
                if (key != null) builder.UseSetting("Jwt:Secret", key);
                if (folder != null) builder.UseContentRoot(folder);
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll<DbContextOptions<ApplicationDbContext>>();
                    services.AddDbContext<ApplicationDbContext>(options => options.UseInMemoryDatabase(database));
                });
            });
        }

        private static string SourceFolder()
        {
            var folder = new DirectoryInfo(AppContext.BaseDirectory);
            while (!File.Exists(Path.Combine(folder!.FullName, "LogisticsInventory.sln"))) folder = folder.Parent;
            return Path.Combine(folder.FullName, "src", "LogisticsAPI");
        }

        private sealed class TemporaryFolder : IDisposable
        {
            public string Path { get; } = Directory.CreateTempSubdirectory("signing-key-").FullName;

            public void Dispose() => Directory.Delete(Path, recursive: true);
        }
    }
}
