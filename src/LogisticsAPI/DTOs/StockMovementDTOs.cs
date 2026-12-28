using System.ComponentModel.DataAnnotations;
using System.Runtime.Serialization;

namespace LogisticsAPI.DTOs
{
    [DataContract]
    public class CreateStockMovementRequest
    {
        [Required]
        [DataMember]
        public int InventoryItemId { get; set; }

        [Required]
        [RegularExpression("^(IN|OUT|ADJUSTMENT)$", ErrorMessage = "Type must be IN, OUT, or ADJUSTMENT.")]
        [DataMember]
        public string Type { get; set; } = string.Empty;

        [Range(1, int.MaxValue)]
        [DataMember]
        public int Quantity { get; set; }

        [StringLength(500)]
        [DataMember]
        public string? Reason { get; set; }

        [StringLength(50)]
        [DataMember]
        public string? MovementReasonCode { get; set; }

        /// <summary>The stock that the user saw. When it is another one by now, nothing is saved.</summary>
        [Range(0, int.MaxValue)]
        [DataMember]
        public int? ExpectedStock { get; set; }

        /// <summary>The client's own number for this request. The same number again gets the first answer, and nothing is done twice.</summary>
        [StringLength(64, MinimumLength = 8)]
        [DataMember]
        public string? RequestId { get; set; }
    }

    [DataContract]
    public class ReverseStockMovementRequest
    {
        /// <summary>The client's own number for this request. The same number again gets the first answer, and nothing is done twice.</summary>
        [StringLength(64, MinimumLength = 8)]
        [DataMember]
        public string? RequestId { get; set; }
    }

    [DataContract]
    public class StockTransferRequest
    {
        [Required]
        [DataMember]
        public int SourceWarehouseId { get; set; }

        [Required]
        [DataMember]
        public int DestinationWarehouseId { get; set; }

        [Required]
        [DataMember]
        public int InventoryItemId { get; set; }

        [Range(1, int.MaxValue, ErrorMessage = "Quantity must be at least 1.")]
        [DataMember]
        public int Quantity { get; set; }

        [StringLength(500)]
        [DataMember]
        public string? Reason { get; set; }
    }

    [DataContract]
    public class StockTransferResponse
    {
        [DataMember]
        public StockMovementResponse OutMovement { get; set; } = null!;

        [DataMember]
        public StockMovementResponse InMovement { get; set; } = null!;
    }

    [DataContract]
    public class StockMovementResponse
    {
        [DataMember]
        public int Id { get; set; }

        [DataMember]
        public string ItemName { get; set; } = string.Empty;

        [DataMember]
        public string ItemSKU { get; set; } = string.Empty;

        [DataMember]
        public string Type { get; set; } = string.Empty;

        [DataMember]
        public int Quantity { get; set; }

        [DataMember]
        public string? Reason { get; set; }

        [DataMember]
        public DateTime Timestamp { get; set; }

        [DataMember]
        public string? MovementReasonCode { get; set; }
    }
}
