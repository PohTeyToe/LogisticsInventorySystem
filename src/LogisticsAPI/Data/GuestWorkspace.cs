using System.Security.Cryptography;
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
        /// <summary>A copy's name is this and its random key.</summary>
        public const string TenantName = "Guest demo";
        /// <summary>Marks a guest's token and holds the key of its copy. It names no user account.</summary>
        public const string Claim = "guest";
        /// <summary>The authorization policy that refuses guests.</summary>
        public const string AccountOnly = "AccountOnly";
        public static readonly TimeSpan Lifetime = TimeSpan.FromHours(4);
        public const int MaxOpen = 200;

        /// <summary>Returns the new tenant's id and key, or null when too many are open.</summary>
        public static async Task<(int TenantId, string Key)?> CreateAsync(ApplicationDbContext context, ILogger logger)
        {
            // The margin outlasts the clock skew that the token check allows.
            var expired = DateTime.UtcNow - Lifetime - TimeSpan.FromMinutes(5);
            var copies = context.Tenants.Where(t => t.Name.StartsWith(TenantName));

            foreach (var id in await copies.Where(t => t.CreatedAt < expired).Select(t => t.Id).ToListAsync())
            {
                // Each on its own, so that one that cannot be deleted stays whole and stops nobody.
                try
                {
                    await using var deletion = await context.Database.BeginTransactionAsync();
                    await DeleteAsync(context, id);
                    await deletion.CommitAsync();
                }
                catch (Exception ex)
                {
                    logger.LogError(ex, "The expired guest copy {TenantId} could not be deleted", id);
                }
            }

            await using var transaction = await context.Database.BeginTransactionAsync();
            if (await copies.CountAsync(t => t.CreatedAt >= expired) >= MaxOpen) return null;

            var key = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
            var tenant = new Tenant { Name = NameFor(key) };
            context.Tenants.Add(tenant);
            await context.SaveChangesAsync();

            context.SetTenantId(tenant.Id);
            await SeedData.AddSampleDataAsync(context, tenant.Id);
            await transaction.CommitAsync();
            return (tenant.Id, key);
        }

        /// <summary>
        /// Whether a token belongs to this very copy. The number alone does not say so: when the database starts
        /// empty again, the numbers do too, and a token from before would open a later visitor's copy.
        /// </summary>
        public static async Task<bool> ExistsAsync(ApplicationDbContext context, string? tenantId, string key) =>
            int.TryParse(tenantId, out var id) &&
            await context.Tenants.AnyAsync(t => t.Id == id && t.Name == NameFor(key));

        private static string NameFor(string key) => $"{TenantName} {key}";

        private static async Task DeleteAsync(ApplicationDbContext context, int tenantId)
        {
            context.SetTenantId(tenantId);
            await context.RequestRecords.ExecuteDeleteAsync();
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
