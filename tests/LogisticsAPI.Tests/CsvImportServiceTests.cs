using System.Text;
using LogisticsAPI.Services;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;

namespace LogisticsAPI.Tests
{
    public class CsvImportServiceTests
    {
        private CsvImportService CreateService(string? dbName = null)
        {
            var context = TestDbContextFactory.Create(dbName);
            var logger = new Mock<ILogger<CsvImportService>>();
            return new CsvImportService(context, logger.Object);
        }

        private static Stream CreateCsvStream(string content)
        {
            return new MemoryStream(Encoding.UTF8.GetBytes(content));
        }

        [Fact]
        public async Task ImportInventoryItems_WithValidCsv_ImportsSuccessfully()
        {
            var service = CreateService();
            var csv = "SKU,Name,Description,Quantity,Location,UnitPrice\nTEST-001,Widget,A widget,10,Shelf A,9.99\nTEST-002,Gadget,A gadget,5,Shelf B,19.99";
            using var stream = CreateCsvStream(csv);

            var result = await service.ImportInventoryItemsAsync(stream);

            Assert.Equal(2, result.SuccessCount);
            Assert.Equal(0, result.ErrorCount);
            Assert.Equal(2, result.TotalRows);
        }

        [Fact]
        public async Task ImportInventoryItems_WithMissingRequiredFields_ReportsErrors()
        {
            var service = CreateService();
            var csv = "SKU,Name,Quantity,UnitPrice\n,Missing SKU,10,9.99\nTEST-001,,5,19.99";
            using var stream = CreateCsvStream(csv);

            var result = await service.ImportInventoryItemsAsync(stream);

            Assert.Equal(0, result.SuccessCount);
            Assert.Equal(2, result.ErrorCount);
        }

        [Fact]
        public async Task ImportInventoryItems_WithMixedValidAndInvalid_ProcessesBoth()
        {
            var service = CreateService();
            var csv = "SKU,Name,Quantity,UnitPrice\nGOOD-001,Good Item,10,5.00\n,Bad Item,10,5.00\nGOOD-002,Another Good,20,15.00";
            using var stream = CreateCsvStream(csv);

            var result = await service.ImportInventoryItemsAsync(stream);

            Assert.Equal(2, result.SuccessCount);
            Assert.Equal(1, result.ErrorCount);
        }

        [Fact]
        public async Task ImportInventoryItems_WithDuplicateSku_UpdatesExisting()
        {
            var dbName = Guid.NewGuid().ToString();
            var service = CreateService(dbName);

            // First import
            var csv1 = "SKU,Name,Quantity,UnitPrice\nDUP-001,Original Name,10,5.00";
            using (var stream1 = CreateCsvStream(csv1))
            {
                await service.ImportInventoryItemsAsync(stream1);
            }

            // Second import with same SKU
            var service2 = CreateService(dbName);
            var csv2 = "SKU,Name,Quantity,UnitPrice\nDUP-001,Updated Name,20,10.00";
            using (var stream2 = CreateCsvStream(csv2))
            {
                var result = await service2.ImportInventoryItemsAsync(stream2);
                Assert.Equal(1, result.SuccessCount);
                Assert.Equal(0, result.ErrorCount);
            }
        }

        [Fact]
        public async Task ImportInventoryItems_WithSkuOfAnotherTenant_LeavesThatItemAlone()
        {
            var dbName = Guid.NewGuid().ToString();
            using (var stream = CreateCsvStream("SKU,Name,Quantity,UnitPrice\nSHARED-001,Tenant 1 Item,10,5.00"))
            {
                await CreateService(dbName).ImportInventoryItemsAsync(stream);
            }

            using var tenant2 = TestDbContextFactory.Create(dbName);
            tenant2.SetTenantId(2);
            var service = new CsvImportService(tenant2, new Mock<ILogger<CsvImportService>>().Object);
            var csv = "SKU,Name,Quantity,UnitPrice\nSHARED-001,Tenant 2 Item,99,1.00\nOWN-001,Own Item,7,2.00";
            using var previewStream = CreateCsvStream(csv);
            var preview = await service.ValidateInventoryItemsAsync(previewStream);
            Assert.Equal(1, preview.SuccessCount);
            Assert.Equal("SKU", Assert.Single(preview.Errors).Field);

            using var stream2 = CreateCsvStream(csv);

            var result = await service.ImportInventoryItemsAsync(stream2);

            Assert.Equal(1, result.SuccessCount);
            Assert.Equal("SKU", Assert.Single(result.Errors).Field);

            using var tenant1 = TestDbContextFactory.Create(dbName);
            var item = Assert.Single(tenant1.InventoryItems);
            Assert.Equal("Tenant 1 Item", item.Name);
            Assert.Equal(10, item.Quantity);
        }

        [Fact]
        public async Task ImportInventoryItems_WithNegativeQuantity_ReportsError()
        {
            var service = CreateService();
            var csv = "SKU,Name,Quantity,UnitPrice\nNEG-001,Negative Qty,-5,10.00";
            using var stream = CreateCsvStream(csv);

            var result = await service.ImportInventoryItemsAsync(stream);

            Assert.Equal(0, result.SuccessCount);
            Assert.Equal(1, result.ErrorCount);
            Assert.Contains(result.Errors, e => e.Field == "Quantity");
        }

        [Fact]
        public async Task ImportInventoryItems_WithEmptyFile_ReturnsEmptyResult()
        {
            var service = CreateService();
            var csv = "SKU,Name,Quantity,UnitPrice";
            using var stream = CreateCsvStream(csv);

            var result = await service.ImportInventoryItemsAsync(stream);

            Assert.Equal(0, result.SuccessCount);
            Assert.Equal(0, result.TotalRows);
        }

        [Fact]
        public async Task ValidateInventoryItems_WithDuplicateSkuInFile_ReportsError()
        {
            var service = CreateService();
            var csv = "SKU,Name,Quantity,UnitPrice\nDUP-001,Item A,10,5.00\nDUP-001,Item B,20,10.00";
            using var stream = CreateCsvStream(csv);

            var result = await service.ValidateInventoryItemsAsync(stream);

            Assert.Equal(1, result.SuccessCount);
            Assert.Equal(1, result.ErrorCount);
            Assert.Contains(result.Errors, e => e.Message.Contains("Duplicate SKU"));
        }

        [Fact]
        public async Task ValidateInventoryItems_WithValidData_ReturnsSuccess()
        {
            var service = CreateService();
            var csv = "SKU,Name,Quantity,UnitPrice\nVAL-001,Valid Item,10,5.00\nVAL-002,Another Valid,20,15.00";
            using var stream = CreateCsvStream(csv);

            var result = await service.ValidateInventoryItemsAsync(stream);

            Assert.Equal(2, result.SuccessCount);
            Assert.Equal(0, result.ErrorCount);
        }

        [Fact]
        public async Task ImportInventoryItems_WithNegativeUnitPrice_ReportsError()
        {
            var service = CreateService();
            var csv = "SKU,Name,Quantity,UnitPrice\nPRICE-001,Bad Price,10,-5.00";
            using var stream = CreateCsvStream(csv);

            var result = await service.ImportInventoryItemsAsync(stream);

            Assert.Equal(0, result.SuccessCount);
            Assert.Equal(1, result.ErrorCount);
            Assert.Contains(result.Errors, e => e.Field == "UnitPrice");
        }

        private async Task SeedKeepItemAsync(string dbName)
        {
            using var stream = CreateCsvStream(
                "SKU,Name,Description,Quantity,Location,UnitPrice\nKEEP-001,Original,Fragile,10,Shelf A,5.00");
            Assert.Equal(1, (await CreateService(dbName).ImportInventoryItemsAsync(stream)).SuccessCount);
        }

        private static void AssertKeepItem(string dbName, string name, int quantity, decimal unitPrice)
        {
            using var context = TestDbContextFactory.Create(dbName);
            var item = Assert.Single(context.InventoryItems);
            Assert.Equal(name, item.Name);
            Assert.Equal(quantity, item.Quantity);
            Assert.Equal(unitPrice, item.UnitPrice);
            Assert.Equal("Fragile", item.Description);
            Assert.Equal("Shelf A", item.Location);
        }

        [Theory]
        [InlineData("SKU,Name\nKEEP-001,Renamed", "Quantity, UnitPrice")]
        [InlineData("SKU,Name,UnitPrice\nKEEP-001,Renamed,6.00", "Quantity")]
        [InlineData("SKU,Name,Quantity\nKEEP-001,Renamed,20", "UnitPrice")]
        [InlineData("SKU,Name,quantity,UnitPrice\nKEEP-001,Renamed,20,6.00", "Quantity")]
        [InlineData("SKU,Name, Quantity,UnitPrice\nKEEP-001,Renamed,20,6.00", "Quantity")]
        [InlineData("SKU,Name,Quantity,UnitPrice,Quantity\nKEEP-001,Renamed,0,6.00,20", "Quantity")]
        [InlineData("SKU,Name,Quantity,UnitPrice,Description,Description\nKEEP-001,Renamed,20,6.00,,New", "Description")]
        [InlineData("SKU,Name,Quantity,UnitPrice,Location,Location\nKEEP-001,Renamed,20,6.00,,New", "Location")]
        public async Task MissingOrRepeatedColumn_RejectsFileInPreviewAndImport(string csv, string column)
        {
            var dbName = Guid.NewGuid().ToString();
            await SeedKeepItemAsync(dbName);

            using var previewStream = CreateCsvStream(csv);
            var preview = await CreateService(dbName).ValidateInventoryItemsAsync(previewStream);
            using var importStream = CreateCsvStream(csv);
            var import = await CreateService(dbName).ImportInventoryItemsAsync(importStream);

            foreach (var result in new[] { preview, import })
            {
                Assert.Equal(0, result.SuccessCount);
                Assert.Equal(1, result.ErrorCount);
                var error = Assert.Single(result.Errors);
                Assert.Equal("Header", error.Field);
                Assert.Contains($": {column}.", error.Message);
            }
            AssertKeepItem(dbName, "Original", 10, 5.00m);
        }

        [Theory]
        [InlineData("KEEP-001,Renamed,,6.00")]
        [InlineData("KEEP-001,Renamed,20,")]
        [InlineData("KEEP-001,Renamed")]
        [InlineData("KEEP-001,Renamed,20")]
        [InlineData("KEEP-001,Renamed,abc,6.00")]
        [InlineData("KEEP-001,Renamed,1.5,6.00")]
        [InlineData("KEEP-001,Renamed,99999999999,6.00")]
        [InlineData("KEEP-001,Renamed,20,xyz")]
        public async Task UnreadableNumber_RejectsFileInPreviewAndImport(string row)
        {
            var dbName = Guid.NewGuid().ToString();
            await SeedKeepItemAsync(dbName);
            var csv = "SKU,Name,Quantity,UnitPrice\nNEW-001,Valid Row,1,1.00\n" + row;

            using var previewStream = CreateCsvStream(csv);
            var preview = await CreateService(dbName).ValidateInventoryItemsAsync(previewStream);
            using var importStream = CreateCsvStream(csv);
            var import = await CreateService(dbName).ImportInventoryItemsAsync(importStream);

            foreach (var result in new[] { preview, import })
            {
                Assert.Equal(0, result.SuccessCount);
                Assert.Equal("File", Assert.Single(result.Errors).Field);
            }
            AssertKeepItem(dbName, "Original", 10, 5.00m);
        }

        [Theory]
        [InlineData("SKU,Name,Quantity,UnitPrice,Description,Location\nKEEP-001,Renamed,20,6.00")]
        [InlineData("SKU,Name,Quantity,UnitPrice\nKEEP-001,Renamed,1,200,6.00")]
        [InlineData("SKU,Name,Quantity,UnitPrice,Location\nKEEP-001,Renamed,1,2,\"Shelf\nB,Gadget,50,6,Shelf B")]
        [InlineData("SKU,Name,Quantity,UnitPrice,Notes\nKEEP-001,Renamed,1,2,\"Shelf\nB,Gadget,50,6,Shelf B")]
        public async Task MalformedRow_RejectsFileInPreviewAndImport(string csv)
        {
            var dbName = Guid.NewGuid().ToString();
            await SeedKeepItemAsync(dbName);

            using var previewStream = CreateCsvStream(csv);
            var preview = await CreateService(dbName).ValidateInventoryItemsAsync(previewStream);
            using var importStream = CreateCsvStream(csv);
            var import = await CreateService(dbName).ImportInventoryItemsAsync(importStream);

            foreach (var result in new[] { preview, import })
            {
                Assert.Equal(0, result.SuccessCount);
                Assert.Equal("File", Assert.Single(result.Errors).Field);
            }
            AssertKeepItem(dbName, "Original", 10, 5.00m);
        }

        [Fact]
        public async Task ImportInventoryItems_WithExplicitZeroAndNoOptionalColumns_WritesZeroAndKeepsText()
        {
            var dbName = Guid.NewGuid().ToString();
            await SeedKeepItemAsync(dbName);

            using var stream = CreateCsvStream("SKU,Name,Quantity,UnitPrice\nKEEP-001,Renamed,0,0");
            var result = await CreateService(dbName).ImportInventoryItemsAsync(stream);

            Assert.Equal(1, result.SuccessCount);
            AssertKeepItem(dbName, "Renamed", 0, 0m);
        }

        [Fact]
        public async Task ImportInventoryItems_WithEmptyOptionalCells_ClearsText()
        {
            var dbName = Guid.NewGuid().ToString();
            await SeedKeepItemAsync(dbName);

            using var stream = CreateCsvStream(
                "SKU,Name,Description,Quantity,Location,UnitPrice\nKEEP-001,Renamed,,10,,5.00");
            await CreateService(dbName).ImportInventoryItemsAsync(stream);

            using var context = TestDbContextFactory.Create(dbName);
            var item = Assert.Single(context.InventoryItems);
            Assert.True(string.IsNullOrEmpty(item.Description));
            Assert.True(string.IsNullOrEmpty(item.Location));
        }

        [Theory]
        [InlineData("KEEP-001", "KEEP-001")]
        [InlineData("KEEP-001", "keep-001")]
        [InlineData("NEW-001", "NEW-001")]
        [InlineData("NEW-001", "new-001")]
        [InlineData("KEEP-001", "KEEP-001 ")]
        [InlineData("NEW-001", "NEW-001 ")]
        public async Task DuplicateSkuInFile_ImportWritesOnlyTheRowThePreviewAccepted(string first, string second)
        {
            var dbName = Guid.NewGuid().ToString();
            await SeedKeepItemAsync(dbName);
            var csv = $"SKU,Name,Quantity,UnitPrice\n{first},First,20,6.00\n{second},Second,99,7.00";

            using var previewStream = CreateCsvStream(csv);
            var preview = await CreateService(dbName).ValidateInventoryItemsAsync(previewStream);
            using var importStream = CreateCsvStream(csv);
            var import = await CreateService(dbName).ImportInventoryItemsAsync(importStream);

            foreach (var result in new[] { preview, import })
            {
                Assert.Equal(1, result.SuccessCount);
                Assert.Equal(1, result.ErrorCount);
                var error = Assert.Single(result.Errors);
                Assert.Equal(3, error.Row);
                Assert.Contains("Duplicate SKU", error.Message);
            }

            using var context = TestDbContextFactory.Create(dbName);
            var item = Assert.Single(context.InventoryItems.ToList(),
                i => string.Equals(i.SKU, first, StringComparison.OrdinalIgnoreCase));
            Assert.Equal("First", item.Name);
            Assert.Equal(20, item.Quantity);
        }

        [Fact]
        public async Task ImportInventoryItems_KeepsLegitimateQuotesAndMultilineFields()
        {
            var dbName = Guid.NewGuid().ToString();
            using var stream = CreateCsvStream("SKU,Name,Quantity,UnitPrice,Description\nQ1,6\" pipe,1,2,\"First line\nsecond line\"");
            var result = await CreateService(dbName).ImportInventoryItemsAsync(stream);
            Assert.Equal(1, result.SuccessCount);
            using var db = TestDbContextFactory.Create(dbName);
            var item = Assert.Single(db.InventoryItems);
            Assert.Equal("6\" pipe", item.Name);
            Assert.Equal("First line\nsecond line", item.Description);
        }

        [Fact]
        public async Task ImportInventoryItems_WithExtraColumns_IgnoresExtras()
        {
            var service = CreateService();
            var csv = "SKU,Name,Quantity,UnitPrice,ExtraCol1,ExtraCol2\nEXT-001,Extra Cols,5,10.00,ignored,also_ignored";
            using var stream = CreateCsvStream(csv);

            var result = await service.ImportInventoryItemsAsync(stream);

            Assert.Equal(1, result.SuccessCount);
            Assert.Equal(0, result.ErrorCount);
        }

        [Fact]
        public async Task ImportInventoryItems_WithWhitespaceOnlySku_ReportsError()
        {
            var service = CreateService();
            var csv = "SKU,Name,Quantity,UnitPrice\n   ,Whitespace SKU,10,5.00";
            using var stream = CreateCsvStream(csv);

            var result = await service.ImportInventoryItemsAsync(stream);

            Assert.Equal(0, result.SuccessCount);
            Assert.Equal(1, result.ErrorCount);
            Assert.Contains(result.Errors, e => e.Field == "SKU");
        }
    }
}
