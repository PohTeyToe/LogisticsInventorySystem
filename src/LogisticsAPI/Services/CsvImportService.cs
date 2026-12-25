using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using CsvHelper;
using CsvHelper.Configuration;
using LogisticsAPI.Data;
using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using Microsoft.EntityFrameworkCore;

namespace LogisticsAPI.Services
{
    public class CsvImportService : ICsvImportService
    {
        /// <summary>The most rows that one uploaded file may hold, for inventory and reservations.</summary>
        public const int MaxRows = 2000;

        // CsvHelper leaves a property at its default when the header is absent, so a missing
        // Quantity or UnitPrice column would read as zero. It reads the first of repeated headers.
        private static readonly string[] RequiredColumns =
        {
            nameof(CsvInventoryRecord.SKU),
            nameof(CsvInventoryRecord.Name),
            nameof(CsvInventoryRecord.Quantity),
            nameof(CsvInventoryRecord.UnitPrice)
        };

        // Decimal parsing ignores where grouping commas sit, so "9,99" would read as 999.
        private static readonly Regex GroupedNumber = new(@"^[^0-9,]*[1-9][0-9]{0,2}(,[0-9]{3})+(?![0-9,])");

        private readonly ApplicationDbContext _context;
        private readonly ILogger<CsvImportService> _logger;

        public CsvImportService(ApplicationDbContext context, ILogger<CsvImportService> logger)
        {
            _context = context;
            _logger = logger;
        }

        public async Task<ImportResult> ImportInventoryItemsAsync(Stream csvStream)
        {
            var result = new ImportResult();
            var records = ParseCsvRecords(csvStream, result);

            if (records == null || !records.Any())
            {
                return result;
            }

            var seenSkus = NewSkuSet();
            var places = await LoadPlacesAsync(records);

            foreach (var (record, rowIndex) in records.Select((r, i) => (r, i + 2))) // +2 for header + 1-based
            {
                try
                {
                    var (existingItem, errors) = await CheckRecordAsync(record, rowIndex, seenSkus, places);
                    if (errors.Any())
                    {
                        result.Errors.AddRange(errors);
                        result.ErrorCount++;
                        continue;
                    }

                    var categoryId = Find(places.Categories, record.Category);
                    var warehouseId = Find(places.Warehouses, record.Warehouse);
                    if (existingItem != null)
                    {
                        // Update existing item. Optional columns that are not in the file stay unchanged.
                        existingItem.Name = record.Name;
                        if (record.Description != null) existingItem.Description = record.Description;
                        if (existingItem.Quantity != record.Quantity)
                        {
                            existingItem.Quantity = record.Quantity;
                            _context.StockMovements.Add(new StockMovement
                            {
                                InventoryItemId = existingItem.Id,
                                Type = "ADJUSTMENT",
                                Quantity = record.Quantity,
                                Reason = "CSV import"
                            });
                        }
                        if (categoryId.HasValue) existingItem.CategoryId = categoryId;
                        if (warehouseId.HasValue) existingItem.WarehouseId = warehouseId;
                        if (record.Location != null) existingItem.Location = record.Location;
                        existingItem.UnitPrice = record.UnitPrice;
                        existingItem.UpdatedAt = DateTime.UtcNow;
                        _logger.LogInformation("Updated existing item with SKU {SKU}", record.SKU);
                    }
                    else
                    {
                        // Create new item
                        var item = new InventoryItem
                        {
                            SKU = record.SKU,
                            Name = record.Name,
                            Description = record.Description,
                            Quantity = record.Quantity,
                            Location = record.Location,
                            UnitPrice = record.UnitPrice,
                            CategoryId = categoryId,
                            WarehouseId = warehouseId,
                            CreatedAt = DateTime.UtcNow,
                            UpdatedAt = DateTime.UtcNow
                        };

                        _context.InventoryItems.Add(item);
                    }

                    result.SuccessCount++;
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Error processing row {Row}", rowIndex);
                    result.Errors.Add(new ImportError
                    {
                        Row = rowIndex,
                        Field = "General",
                        Message = "This row could not be checked, so it was not imported. Try it again."
                    });
                    result.ErrorCount++;
                }
            }

            if (result.SuccessCount > 0)
            {
                await _context.SaveChangesAsync();
            }

            result.TotalRows = result.SuccessCount + result.ErrorCount;
            return result;
        }

        public async Task<ImportResult> ValidateInventoryItemsAsync(Stream csvStream)
        {
            var result = new ImportResult();
            var records = ParseCsvRecords(csvStream, result);

            if (records == null || !records.Any())
            {
                return result;
            }

            var seenSkus = NewSkuSet();
            var places = await LoadPlacesAsync(records);

            foreach (var (record, rowIndex) in records.Select((r, i) => (r, i + 2)))
            {
                var (_, errors) = await CheckRecordAsync(record, rowIndex, seenSkus, places);
                if (errors.Any())
                {
                    result.Errors.AddRange(errors);
                    result.ErrorCount++;
                }
                else
                {
                    result.SuccessCount++;
                }
            }

            result.TotalRows = result.SuccessCount + result.ErrorCount;
            return result;
        }

        // Import and preview share this check so a preview reports the rows an import would accept.
        private async Task<(InventoryItem? ExistingItem, List<ImportError> Errors)> CheckRecordAsync(
            CsvInventoryRecord record, int rowIndex, HashSet<string> seenSkus, Places places)
        {
            var errors = ValidateRecord(record, rowIndex, places);
            if (errors.Any())
            {
                return (null, errors);
            }

            record.SKU = record.SKU.TrimEnd();
            if (!seenSkus.Add(record.SKU))
            {
                errors.Add(new ImportError
                {
                    Row = rowIndex,
                    Field = "SKU",
                    Message = $"Duplicate SKU '{record.SKU}' found in file."
                });
                return (null, errors);
            }

            var existingItem = await _context.InventoryItems
                .FirstOrDefaultAsync(i => i.SKU == record.SKU);

            return (existingItem, errors);
        }

        // The categories and warehouses that a row can name.
        private sealed record Places(Dictionary<string, int> Categories, Dictionary<string, int> Warehouses);

        private async Task<Places> LoadPlacesAsync(List<CsvInventoryRecord> records) =>
            records.All(r => string.IsNullOrWhiteSpace(r.Category) && string.IsNullOrWhiteSpace(r.Warehouse))
                ? new(new(), new())
                : new(
                    ByName(await _context.Categories.Select(c => new KeyValuePair<string, int>(c.Name, c.Id)).ToListAsync()),
                    ByName(await _context.Warehouses.Select(w => new KeyValuePair<string, int>(w.Name, w.Id)).ToListAsync()));

        private static Dictionary<string, int> ByName(IEnumerable<KeyValuePair<string, int>> places)
        {
            var byName = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            foreach (var (name, id) in places) byName.TryAdd(name.Trim(), id);
            return byName;
        }

        private static int? Find(Dictionary<string, int> places, string? name) =>
            !string.IsNullOrWhiteSpace(name) && places.TryGetValue(name.Trim(), out var id) ? id : null;

        // SQL Server ignores case (by default) and trailing spaces when it compares SKUs.
        private static HashSet<string> NewSkuSet() => new(StringComparer.OrdinalIgnoreCase);

        public static RefusedException TooManyRows() =>
            new($"The file has more than {MaxRows.ToString("N0", CultureInfo.InvariantCulture)} rows. Split it into smaller files.");

        private List<CsvInventoryRecord>? ParseCsvRecords(Stream csvStream, ImportResult result)
        {
            try
            {
                // Reject invalid UTF-8 instead of replacing it. "true" keeps the check on for files with a UTF-8 BOM.
                using var reader = new StreamReader(csvStream,
                    new UTF8Encoding(encoderShouldEmitUTF8Identifier: true, throwOnInvalidBytes: true));
                using var csv = new CsvReader(reader, new CsvConfiguration(CultureInfo.InvariantCulture)
                {
                    HasHeaderRecord = true,
                    MissingFieldFound = null,
                    HeaderValidated = null,
                    // A short row would blank optional text and an unquoted comma would shift values.
                    DetectColumnCountChanges = true,
                    BadDataFound = context =>
                    {
                        // An unclosed quoted field can consume the following rows.
                        if (context.Field.StartsWith('"'))
                            throw new FormatException("Malformed quoted CSV field.");
                    }
                });

                if (!csv.Read())
                {
                    return null;
                }

                csv.ReadHeader();
                var header = csv.HeaderRecord ?? Array.Empty<string>();
                var invalidColumns = RequiredColumns.Where(c => header.Count(h => h == c) != 1).ToList();
                foreach (var column in new[] { nameof(CsvInventoryRecord.Description), nameof(CsvInventoryRecord.Location),
                             nameof(CsvInventoryRecord.Category), nameof(CsvInventoryRecord.Warehouse) })
                {
                    if (header.Count(h => h == column) > 1) invalidColumns.Add(column);
                }
                if (invalidColumns.Any())
                {
                    result.Errors.Add(new ImportError
                    {
                        Row = 1,
                        Field = "Header",
                        Message = $"Column(s) missing or repeated: {string.Join(", ", invalidColumns)}. Names must match exactly, including case and spaces."
                    });
                    result.ErrorCount++;
                    return null;
                }

                var records = new List<CsvInventoryRecord>();
                while (csv.Read())
                {
                    if (records.Count == MaxRows) throw TooManyRows();
                    // CsvHelper parses lazily. Check even fields the import does not map.
                    _ = csv.Parser.Record;
                    var price = csv.GetField(nameof(CsvInventoryRecord.UnitPrice));
                    if (price != null && price.Contains(',') && !GroupedNumber.IsMatch(price))
                    {
                        throw new FormatException($"UnitPrice in row {records.Count + 2} has a misplaced comma. Use a point for decimals, as in 1200.00 or 1,200.00, and check every price.");
                    }
                    records.Add(csv.GetRecord<CsvInventoryRecord>());
                }
                return records;
            }
            catch (Exception ex) when (ex is not RefusedException)
            {
                _logger.LogError(ex, "Error parsing CSV file");
                result.Errors.Add(new ImportError
                {
                    Row = 0,
                    Field = "File",
                    Message = ex is DecoderFallbackException
                        ? "The file contains text that is not valid UTF-8. Export it again as UTF-8."
                        : $"Error parsing CSV: {ex.Message}"
                });
                result.ErrorCount++;
                return null;
            }
        }

        private static List<ImportError> ValidateRecord(CsvInventoryRecord record, int rowIndex, Places places)
        {
            var errors = new List<ImportError>();

            if (string.IsNullOrWhiteSpace(record.SKU))
            {
                errors.Add(new ImportError
                {
                    Row = rowIndex,
                    Field = "SKU",
                    Message = "SKU is required."
                });
            }
            // Databases can disagree on whether such a SKU equals the clean one, so refuse it.
            else if (record.SKU.TrimEnd() != record.SKU.TrimEnd(' '))
            {
                errors.Add(new ImportError
                {
                    Row = rowIndex,
                    Field = "SKU",
                    Message = "SKU ends with hidden whitespace, such as a tab. Check the intended SKU against the inventory and other rows in this file."
                });
            }

            if (string.IsNullOrWhiteSpace(record.Name))
            {
                errors.Add(new ImportError
                {
                    Row = rowIndex,
                    Field = "Name",
                    Message = "Name is required."
                });
            }

            if (record.Quantity < 0)
            {
                errors.Add(new ImportError
                {
                    Row = rowIndex,
                    Field = "Quantity",
                    Message = "Quantity cannot be negative."
                });
            }

            if (record.UnitPrice < 0)
            {
                errors.Add(new ImportError
                {
                    Row = rowIndex,
                    Field = "UnitPrice",
                    Message = "Unit price cannot be negative."
                });
            }

            foreach (var (field, name, known) in new[]
                     { ("Category", record.Category, places.Categories), ("Warehouse", record.Warehouse, places.Warehouses) })
            {
                if (!string.IsNullOrWhiteSpace(name) && Find(known, name) == null)
                {
                    errors.Add(new ImportError
                    {
                        Row = rowIndex,
                        Field = field,
                        Message = $"There is no {field.ToLowerInvariant()} named '{name}'. Add it first, or leave the cell empty."
                    });
                }
            }

            return errors;
        }
    }

    public class CsvInventoryRecord
    {
        public string SKU { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public string? Description { get; set; }
        public int Quantity { get; set; }
        public string? Location { get; set; }
        public decimal UnitPrice { get; set; }
        public string? Category { get; set; }
        public string? Warehouse { get; set; }
    }
}
