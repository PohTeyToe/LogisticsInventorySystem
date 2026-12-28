using System.ComponentModel.DataAnnotations;

namespace LogisticsAPI.Models
{
    /// <summary>
    /// A write that a client has numbered. It is saved together with what it did, so the same number can never do it twice.
    /// </summary>
    public class RequestRecord
    {
        public int Id { get; set; }

        public int TenantId { get; set; }

        /// <summary>The client's own number for the request.</summary>
        [Required]
        [StringLength(64)]
        public string Key { get; set; } = string.Empty;

        /// <summary>What was asked for, so that a number cannot be used for something else.</summary>
        [Required]
        [StringLength(100)]
        public string What { get; set; } = string.Empty;

        /// <summary>The movement or order that came of it.</summary>
        public int EntityId { get; set; }

        /// <summary>The movement that it took back. No other request can take back the same one.</summary>
        public int? ReversesId { get; set; }
    }
}
