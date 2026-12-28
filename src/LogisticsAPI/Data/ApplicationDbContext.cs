using System.Text.Json;
using LogisticsAPI.Models;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;

namespace LogisticsAPI.Data
{
    public class ApplicationDbContext : IdentityDbContext<ApplicationUser>
    {
        private int _tenantId = 1;
        private string? _user;

        public ApplicationDbContext(DbContextOptions<ApplicationDbContext> options) : base(options)
        {
        }

        public void SetTenantId(int tenantId)
        {
            _tenantId = tenantId;
        }

        /// <summary>Who the audit history names for the changes from here on.</summary>
        public void SetUser(string? user)
        {
            _user = user;
        }

        public DbSet<InventoryItem> InventoryItems { get; set; }
        public DbSet<Category> Categories { get; set; }
        public DbSet<Warehouse> Warehouses { get; set; }
        public DbSet<Supplier> Suppliers { get; set; }
        public DbSet<PurchaseOrder> PurchaseOrders { get; set; }
        public DbSet<PurchaseOrderItem> PurchaseOrderItems { get; set; }
        public DbSet<StockMovement> StockMovements { get; set; }
        public DbSet<RequestRecord> RequestRecords { get; set; }
        public DbSet<Tenant> Tenants { get; set; }
        public DbSet<Property> Properties { get; set; }
        public DbSet<PropertyOwner> PropertyOwners { get; set; }
        public DbSet<Reservation> Reservations { get; set; }
        public DbSet<AuditLog> AuditLogs { get; set; }

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            base.OnModelCreating(modelBuilder);

            // Inventory Item configuration
            modelBuilder.Entity<InventoryItem>(entity =>
            {
                entity.HasIndex(e => e.TenantId);
                entity.HasIndex(e => new { e.TenantId, e.SKU }).IsUnique();
                // As SQL Server does by default: "abc-1" and "ABC-1" are the same SKU, also for the index.
                if (Database.IsSqlite()) entity.Property(e => e.SKU).UseCollation("NOCASE");

                entity.HasOne(e => e.Category)
                    .WithMany(c => c.InventoryItems)
                    .HasForeignKey(e => e.CategoryId)
                    .OnDelete(DeleteBehavior.SetNull);

                entity.HasOne(e => e.Warehouse)
                    .WithMany(w => w.InventoryItems)
                    .HasForeignKey(e => e.WarehouseId)
                    .OnDelete(DeleteBehavior.SetNull);

                // Multi-tenant query filter
                entity.HasQueryFilter(e => e.TenantId == _tenantId);
            });

            // Category configuration
            modelBuilder.Entity<Category>(entity =>
            {
                entity.HasIndex(e => e.TenantId);
                entity.HasIndex(e => new { e.TenantId, e.Name }).IsUnique();
                entity.HasQueryFilter(e => e.TenantId == _tenantId);
            });

            // Warehouse configuration
            modelBuilder.Entity<Warehouse>(entity =>
            {
                entity.HasIndex(e => e.TenantId);
                entity.HasQueryFilter(e => e.TenantId == _tenantId);
            });

            // Supplier configuration
            modelBuilder.Entity<Supplier>(entity =>
            {
                entity.HasIndex(e => e.TenantId);
                entity.HasQueryFilter(e => e.TenantId == _tenantId);
            });

            // Purchase Order configuration
            modelBuilder.Entity<PurchaseOrder>(entity =>
            {
                entity.HasIndex(e => e.TenantId);
                entity.HasIndex(e => e.Status);

                entity.Property(e => e.Status)
                    .HasConversion<string>()
                    .HasMaxLength(20);

                entity.HasOne(e => e.Supplier)
                    .WithMany(s => s.PurchaseOrders)
                    .HasForeignKey(e => e.SupplierId)
                    .OnDelete(DeleteBehavior.Restrict);

                entity.HasQueryFilter(e => e.TenantId == _tenantId);
            });

            // Purchase Order Item configuration
            modelBuilder.Entity<PurchaseOrderItem>(entity =>
            {
                entity.HasOne(e => e.PurchaseOrder)
                    .WithMany(po => po.Items)
                    .HasForeignKey(e => e.PurchaseOrderId)
                    .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.InventoryItem)
                    .WithMany()
                    .HasForeignKey(e => e.InventoryItemId)
                    .OnDelete(DeleteBehavior.Restrict);
            });

            // Stock Movement configuration
            modelBuilder.Entity<StockMovement>(entity =>
            {
                entity.HasIndex(e => e.TenantId);
                entity.HasIndex(e => e.Timestamp);

                entity.HasOne(e => e.InventoryItem)
                    .WithMany()
                    .HasForeignKey(e => e.InventoryItemId)
                    .OnDelete(DeleteBehavior.Restrict);

                entity.HasQueryFilter(e => e.TenantId == _tenantId);
            });

            // Numbered writes. The database itself refuses to do one twice, or to take the same movement back twice.
            modelBuilder.Entity<RequestRecord>(entity =>
            {
                entity.HasIndex(e => new { e.TenantId, e.Key }).IsUnique();
                entity.HasIndex(e => new { e.TenantId, e.ReversesId }).IsUnique();
                entity.HasQueryFilter(e => e.TenantId == _tenantId);
            });

            // Property configuration
            modelBuilder.Entity<Property>(entity =>
            {
                entity.HasIndex(e => e.TenantId);
                entity.HasQueryFilter(e => e.TenantId == _tenantId);
            });

            // PropertyOwner configuration
            modelBuilder.Entity<PropertyOwner>(entity =>
            {
                entity.HasIndex(e => e.TenantId);
                entity.HasQueryFilter(e => e.TenantId == _tenantId);
            });

            // Reservation configuration
            modelBuilder.Entity<Reservation>(entity =>
            {
                entity.HasIndex(e => e.TenantId);
                entity.HasQueryFilter(e => e.TenantId == _tenantId);
            });

            // AuditLog configuration
            modelBuilder.Entity<AuditLog>(entity =>
            {
                entity.HasIndex(e => e.TenantId);
                entity.HasIndex(e => e.Timestamp);
                entity.HasIndex(e => new { e.EntityType, e.EntityId });
                // Older rows can hold account data and credentials. Hide the types IsAccountData no longer records.
                entity.HasQueryFilter(e => e.TenantId == _tenantId
                    && e.EntityType != nameof(ApplicationUser)
                    && e.EntityType != nameof(Tenant)
                    && !e.EntityType.StartsWith("Identity"));
            });
        }

        // The changes and their audit rows commit together. A new record gets its number from the first save, so its
        // audit row needs a second one. The original return count is kept.
        public override int SaveChanges()
        {
            var (audits, created) = PrepareAudits();
            using var transaction = NeedsTransaction(created) ? Database.BeginTransaction() : null;
            try
            {
                var saved = base.SaveChanges() - audits.Count;
                if (created.Count > 0)
                {
                    AddAudits(audits, created, "Create");
                    base.SaveChanges();
                }
                transaction?.Commit();
                return saved;
            }
            catch
            {
                DetachAudits(audits);
                throw;
            }
        }

        public override async Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
        {
            var (audits, created) = PrepareAudits();
            await using var transaction = NeedsTransaction(created)
                ? await Database.BeginTransactionAsync(cancellationToken) : null;
            try
            {
                var saved = await base.SaveChangesAsync(cancellationToken) - audits.Count;
                if (created.Count > 0)
                {
                    AddAudits(audits, created, "Create");
                    await base.SaveChangesAsync(cancellationToken);
                }
                if (transaction != null) await transaction.CommitAsync(cancellationToken);
                return saved;
            }
            catch
            {
                DetachAudits(audits); // So that a retry creates them once.
                throw;
            }
        }

        private bool NeedsTransaction(List<EntityEntry> created) =>
            created.Count > 0 && Database.IsRelational() && Database.CurrentTransaction == null;

        /// <summary>Adds the audit rows for changes and deletions, and returns the new records, which come later.</summary>
        private (List<AuditLog> Audits, List<EntityEntry> Created) PrepareAudits()
        {
            SetTenantIdOnEntities();
            // Skip the audit rows themselves and the numbers of the requests, and never copy account data into them.
            var entries = ChangeTracker.Entries().Where(e => e.Entity is not (AuditLog or RequestRecord) && !IsAccountData(e.Entity)).ToList();
            var audits = new List<AuditLog>();
            AddAudits(audits, entries.Where(e => e.State == EntityState.Modified), "Update");
            AddAudits(audits, entries.Where(e => e.State == EntityState.Deleted), "Delete");
            return (audits, entries.Where(e => e.State == EntityState.Added).ToList());
        }

        private void DetachAudits(List<AuditLog> audits)
        {
            foreach (var audit in audits)
                Entry(audit).State = EntityState.Detached;
        }

        private void AddAudits(List<AuditLog> audits, IEnumerable<EntityEntry> entries, string action)
        {
            foreach (var entry in entries.ToList())
            {
                var values = entry.Properties.Where(p => action != "Update" || p.IsModified).ToDictionary(
                    p => p.Metadata.Name,
                    p => action switch
                    {
                        "Create" => p.CurrentValue,
                        "Delete" => p.OriginalValue,
                        _ => new { Old = p.OriginalValue, New = p.CurrentValue }
                    });
                var audit = new AuditLog
                {
                    EntityType = entry.Metadata.ClrType.Name,
                    EntityId = entry.Metadata.FindProperty("Id")?.ClrType == typeof(int) ? (int)entry.Property("Id").CurrentValue! : 0,
                    Action = action,
                    Changes = values.Count > 0 ? JsonSerializer.Serialize(values) : null,
                    Timestamp = DateTime.UtcNow,
                    UserId = _user,
                    TenantId = _tenantId
                };
                audits.Add(audit);
                AuditLogs.Add(audit);
            }
        }

        private void SetTenantIdOnEntities()
        {
            foreach (var entry in ChangeTracker.Entries())
            {
                if (entry.State == EntityState.Added)
                {
                    var tenantProp = entry.Entity.GetType().GetProperty("TenantId");
                    if (tenantProp != null && tenantProp.GetValue(entry.Entity) is int tid && tid == 0)
                    {
                        tenantProp.SetValue(entry.Entity, _tenantId);
                    }
                }
            }
        }

        // Users, roles, sign-in tokens and tenant connection strings. Keep in step with the AuditLog query filter.
        private static bool IsAccountData(object entity) =>
            entity is ApplicationUser or Tenant
            || entity.GetType().Name.StartsWith("Identity", StringComparison.Ordinal);
    }
}
