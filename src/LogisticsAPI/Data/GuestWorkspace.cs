using LogisticsAPI.Models;
using Microsoft.EntityFrameworkCore;

namespace LogisticsAPI.Data
{
    /// <summary>
    /// A visitor's private, throwaway copy of the sample data, held as its own tenant.
    /// The tenant filters keep it apart from the accounts' data and from other visitors.
    /// </summary>
    public static class GuestWorkspace
    {
        public const string TenantName = "Guest demo";
        /// <summary>Marks a guest's token. It names no user account.</summary>
        public const string Claim = "guest";
        /// <summary>The authorization policy that refuses guests.</summary>
        public const string AccountOnly = "AccountOnly";
        public static readonly TimeSpan Lifetime = TimeSpan.FromHours(4);
        public const int MaxOpen = 200;

        /// <summary>Returns the new tenant's id, or null when too many are open.</summary>
        public static async Task<int?> CreateAsync(ApplicationDbContext context)
        {
            // The margin outlasts the clock skew that the token check allows.
            var expired = DateTime.UtcNow - Lifetime - TimeSpan.FromMinutes(5);
            await using var transaction = await context.Database.BeginTransactionAsync();

            var old = await context.Tenants
                .Where(t => t.Name == TenantName && t.CreatedAt < expired).Select(t => t.Id).ToListAsync();
            foreach (var id in old) await DeleteAsync(context, id);

            if (await context.Tenants.CountAsync(t => t.Name == TenantName) >= MaxOpen)
            {
                await transaction.CommitAsync();
                return null;
            }

            var tenant = new Tenant { Name = TenantName };
            context.Tenants.Add(tenant);
            await context.SaveChangesAsync();

            context.SetTenantId(tenant.Id);
            await SeedData.AddSampleDataAsync(context, tenant.Id, withContactEmails: false);
            await transaction.CommitAsync();
            return tenant.Id;
        }

        private static async Task DeleteAsync(ApplicationDbContext context, int tenantId)
        {
            context.SetTenantId(tenantId);
            await context.StockMovements.ExecuteDeleteAsync();
            await context.PurchaseOrders.ExecuteDeleteAsync(); // Its lines go with it.
            await context.InventoryItems.ExecuteDeleteAsync();
            await context.Categories.ExecuteDeleteAsync();
            await context.Warehouses.ExecuteDeleteAsync();
            await context.Suppliers.ExecuteDeleteAsync();
            await context.Reservations.ExecuteDeleteAsync();
            await context.Properties.ExecuteDeleteAsync();
            await context.PropertyOwners.ExecuteDeleteAsync();
            await context.AuditLogs.ExecuteDeleteAsync();
            await context.Tenants.Where(t => t.Id == tenantId).ExecuteDeleteAsync();
        }
    }
}
