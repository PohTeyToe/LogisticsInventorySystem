using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using LogisticsAPI.Hubs;
using LogisticsAPI.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;

namespace LogisticsAPI.Tests
{
    // Who receives a live update? Uses the real hub and notification service with an in-memory
    // stand-in for SignalR's delivery. No connection is opened. All identities are made up.
    public class InventoryHubTenantTests
    {
        private static readonly Dictionary<string, (Func<INotificationService, Task> Send, string Payload)> Events = new()
        {
            ["InventoryUpdated"] = (n => n.NotifyInventoryChangedAsync(7, "Created"), "ItemId=7, Action=Created, Timestamp"),
            ["StockMovementCreated"] = (n => n.NotifyStockMovementAsync(8, "Widget", "IN", 5),
                "MovementId=8, ItemName=Widget, Type=IN, Quantity=5, Timestamp"),
            ["PurchaseOrderUpdated"] = (n => n.NotifyPurchaseOrderUpdatedAsync(9, "Pending"), "OrderId=9, Status=Pending, Timestamp"),
            ["LowStockAlert"] = (n => n.NotifyLowStockAsync(7, "Widget", "ITM-007", 2, 5),
                "ItemId=7, ItemName=Widget, SKU=ITM-007, CurrentQuantity=2, ReorderLevel=5, Timestamp")
        };

        public static IEnumerable<object[]> AllEvents => Events.Keys.Select(name => new object[] { name });

        private readonly FakeSignalR _signalR = new();

        [Theory]
        [MemberData(nameof(AllEvents))]
        public async Task Event_ReachesEveryConnectionOfTheSendersTenantAndNoOther(string name)
        {
            await ConnectOneOfEachAsync();
            await _signalR.ConnectAsync("one-again", User("1"));

            // Tenant 1 is the middleware's default for data. A connection that fell back to it would show up here.
            await Events[name].Send(ServiceFor(User("1")));

            Assert.Equal(new[] { "one", "one-again" }, _signalR.Received.Select(r => r.Connection).Order(StringComparer.Ordinal));
            Assert.All(_signalR.Received, r => Assert.Equal((name, Events[name].Payload), (r.Event, Describe(r.Payload))));
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        [InlineData("abc")]
        public async Task Events_FromAUserWithoutAValidTenant_ReachNobody(string? tenantClaim)
        {
            await ConnectOneOfEachAsync();

            foreach (var (send, _) in Events.Values)
                await send(ServiceFor(User(tenantClaim)));

            Assert.Empty(_signalR.Received);
        }

        [Fact]
        public async Task Events_OutsideARequest_ReachNobody()
        {
            await ConnectOneOfEachAsync();

            foreach (var (send, _) in Events.Values)
                await send(ServiceFor(null));

            Assert.Empty(_signalR.Received);
        }

        // The whole request, with the application's own services and middleware. Without a claim, the
        // middleware takes the tenant of the data from the header. That is not a proven identity.
        [Theory]
        [InlineData("2", null, new[] { "two InventoryUpdated", "two LowStockAlert" })]
        [InlineData(null, "2", new string[0])]
        public async Task ApiRequest_NotifiesOnlyTheTenantInTheClaim(string? tenantClaim, string? tenantHeader, string[] expected)
        {
            await ConnectOneOfEachAsync();
            var identity = new Mock<IClaimsTransformation>();
            identity.Setup(t => t.TransformAsync(It.IsAny<ClaimsPrincipal>())).ReturnsAsync(User(tenantClaim));
            var database = Guid.NewGuid().ToString();

            using var factory = new CustomWebAppFactory();
            using var app = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll<DbContextOptions<ApplicationDbContext>>();
                services.AddDbContext<ApplicationDbContext>(options => options.UseInMemoryDatabase(database));
                services.AddSingleton(identity.Object);
                services.AddSingleton(_signalR.HubContext);
            }));
            using var client = app.CreateClient();
            if (tenantHeader != null)
                client.DefaultRequestHeaders.Add("X-Tenant-Id", tenantHeader);

            using var response = await client.PostAsJsonAsync("/api/Inventory",
                new CreateInventoryItemRequest { SKU = "HUB-001", Name = "Widget", Quantity = 1, ReorderLevel = 5 });

            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            Assert.Equal(2, (await response.Content.ReadFromJsonAsync<InventoryItemResponse>())!.TenantId);
            Assert.Equal(expected, _signalR.Received.Select(r => $"{r.Connection} {r.Event}"));
        }

        private async Task ConnectOneOfEachAsync()
        {
            await _signalR.ConnectAsync("one", User("1"));
            await _signalR.ConnectAsync("two", User("2"));
            await _signalR.ConnectAsync("missing", User(null));
            await _signalR.ConnectAsync("invalid", User("abc"));
        }

        private static ClaimsPrincipal User(string? tenantClaim) => new(new ClaimsIdentity(
            tenantClaim == null ? Array.Empty<Claim>() : new[] { new Claim("tenant_id", tenantClaim) }, "Test"));

        // Null means that there is no request at all.
        private INotificationService ServiceFor(ClaimsPrincipal? user)
        {
            var accessor = new Mock<IHttpContextAccessor>();
            accessor.Setup(a => a.HttpContext).Returns(user == null ? null : new DefaultHttpContext { User = user });
            var services = new ServiceCollection()
                .AddLogging()
                .AddSingleton(_signalR.HubContext)
                .AddSingleton(accessor.Object)
                .BuildServiceProvider();
            return ActivatorUtilities.CreateInstance<NotificationService>(services);
        }

        private static string Describe(object payload) => string.Join(", ", payload.GetType().GetProperties()
            .Select(p => p.Name == "Timestamp" ? p.Name : $"{p.Name}={p.GetValue(payload)}"));

        // Delivers like SignalR: All means every open connection, a group only the ones that joined it.
        private sealed class FakeSignalR
        {
            private readonly HashSet<string> _open = new();
            private readonly HashSet<(string Group, string Connection)> _members = new();
            private readonly Mock<IGroupManager> _groups = new();

            public FakeSignalR()
            {
                _groups.Setup(g => g.AddToGroupAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
                    .Callback<string, string, CancellationToken>((connection, group, _) => _members.Add((group, connection)))
                    .Returns(Task.CompletedTask);

                var clients = new Mock<IHubClients>();
                clients.Setup(c => c.All).Returns(() => new Recipients(this, _open));
                clients.Setup(c => c.Group(It.IsAny<string>())).Returns((string group) =>
                    new Recipients(this, _members.Where(m => m.Group == group).Select(m => m.Connection)));

                var context = new Mock<IHubContext<InventoryHub>>();
                context.Setup(c => c.Clients).Returns(clients.Object);
                context.Setup(c => c.Groups).Returns(_groups.Object);
                HubContext = context.Object;
            }

            public IHubContext<InventoryHub> HubContext { get; }
            public List<(string Connection, string Event, object Payload)> Received { get; } = new();

            public async Task ConnectAsync(string connection, ClaimsPrincipal user)
            {
                _open.Add(connection);
                var caller = new Mock<HubCallerContext>();
                caller.Setup(c => c.ConnectionId).Returns(connection);
                caller.Setup(c => c.User).Returns(user);
                using var hub = new InventoryHub(NullLogger<InventoryHub>.Instance) { Context = caller.Object, Groups = _groups.Object };

                await hub.OnConnectedAsync();

                caller.Verify(c => c.Abort(), Times.Never); // Every signed-in user stays connected, as before.
            }

            private sealed class Recipients : IClientProxy
            {
                private readonly FakeSignalR _signalR;
                private readonly List<string> _connections;

                public Recipients(FakeSignalR signalR, IEnumerable<string> connections) =>
                    (_signalR, _connections) = (signalR, connections.ToList());

                public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default)
                {
                    _signalR.Received.AddRange(_connections.Select(c => (c, method, args.Single()!)));
                    return Task.CompletedTask;
                }
            }
        }
    }
}
