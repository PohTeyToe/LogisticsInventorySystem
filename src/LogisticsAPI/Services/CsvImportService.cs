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

            foreach (var (record, rowIndex) in records.Select((r, i) => (r, i + 2))) // +2 for header + 1-based
            {
                try
                {
                    var (existingItem, errors) = await CheckRecordAsync(record, rowIndex, seenSkus);
                    if (errors.Any())
                    {
                        result.Errors.AddRange(errors);
                        result.ErrorCount++;
                        continue;
                    }

                    if (existingItem != null)
                    {
                        // Update existing item. Optional columns that are not in the file stay unchanged.
                        existingItem.Name = record.Name;
                        if (record.Description != null) existingItem.Description = record.Description;
                        existingItem.Quantity = record.Quantity;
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

            foreach (var (record, rowIndex) in records.Select((r, i) => (r, i + 2)))
            {
                var (_, errors) = await CheckRecordAsync(record, rowIndex, seenSkus);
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
            CsvInventoryRecord record, int rowIndex, HashSet<string> seenSkus)
        {
            var errors = ValidateRecord(record, rowIndex);
            if (errors.Any())
            {
                return (null, errors);
            }

            if (!seenSkus.Add(record.SKU.TrimEnd()))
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
            if (existingItem == null && await IsSkuTakenAsync(record.SKU))
            {
                errors.Add(UnavailableSku(record.SKU, rowIndex));
            }

            return (existingItem, errors);
        }

        // SQL Server ignores case (by default) and trailing spaces when it compares SKUs.
        private static HashSet<string> NewSkuSet() => new(StringComparer.OrdinalIgnoreCase);

        // SKU uniqueness is global. Only check existence outside the current tenant's view.
        private Task<bool> IsSkuTakenAsync(string sku) =>
            _context.InventoryItems.IgnoreQueryFilters().AnyAsync(i => i.SKU == sku);

        private static ImportError UnavailableSku(string sku, int row) => new ImportError
        {
            Row = row,
            Field = "SKU",
            Message = $"SKU '{sku}' is not available."
        };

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
                foreach (var column in new[] { nameof(CsvInventoryRecord.Description), nameof(CsvInventoryRecord.Location) })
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
            catch (Exception ex)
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

        private static List<ImportError> ValidateRecord(CsvInventoryRecord record, int rowIndex)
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
