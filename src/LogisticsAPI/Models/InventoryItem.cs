using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace LogisticsAPI.Models
{
    public class InventoryItem
    {
        public int Id { get; set; }

        [Required]
        [StringLength(50)]
        public string SKU { get; set; } = string.Empty;

        [Required]
        [StringLength(200)]
        public string Name { get; set; } = string.Empty;

        [StringLength(1000)]
        public string? Description { get; set; }

        [Range(0, int.MaxValue)]
        [ConcurrencyCheck]
        public int Quantity { get; set; }

        [StringLength(100)]
        public string? Location { get; set; }

        [Column(TypeName = "decimal(18,2)")]
        public decimal UnitPrice { get; set; }

        public int? CategoryId { get; set; }

        public int? WarehouseId { get; set; }

        [Range(0, int.MaxValue)]
        public int ReorderLevel { get; set; } = 10;

        public int TenantId { get; set; }

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

        [StringLength(100)]
        public string? LotNumber { get; set; }

        [StringLength(100)]
        public string? SerialNumber { get; set; }

        public DateTime? ExpiryDate { get; set; }

        [StringLength(20)]
        public string? UnitOfMeasure { get; set; } = "EA";

        [StringLength(50)]
        public string? WarehouseZone { get; set; }

        [StringLength(10)]
        public string? CurrencyCode { get; set; } = "USD";

        // Navigation properties
        [ForeignKey("CategoryId")]
        public Category? Category { get; set; }

        [ForeignKey("WarehouseId")]
        public Warehouse? Warehouse { get; set; }

        // Backward compatibility
        [NotMapped]
        public DateTime LastUpdated
        {
            get => UpdatedAt;
            set => UpdatedAt = value;
        }
    }
}
