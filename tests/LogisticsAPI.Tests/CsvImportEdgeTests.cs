using System.Text;
using LogisticsAPI.DTOs;
using LogisticsAPI.Models;
using LogisticsAPI.Services;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace LogisticsAPI.Tests
{
    public class CsvImportEdgeTests
    {
        private const string Header = "SKU,Name,Quantity,UnitPrice\n";

        private readonly string _dbName = Guid.NewGuid().ToString();

        [Theory]
        [InlineData("9,99")]
        [InlineData("1,2,3")]
        [InlineData("12,34.56")]
        [InlineData("1,200,00")]
        [InlineData("1,2000")]
        [InlineData("1,200,")]
        [InlineData("0,999")]
        public async Task MisplacedPriceComma_RejectsTheFile(string price)
        {
            var result = await PreviewAndImportAsync(Utf8($"{Header}NEW-001,Valid,1,1.00\nNEW-002,Bad,1,\"{price}\""));

            Assert.Contains("UnitPrice in row 3", AssertFileRejected(result));
            Assert.Empty(Saved());
        }

        [Theory]
        [InlineData(" 1,200 ", "1200")]
        [InlineData("1,234,567.89", "1234567.89")]
        public async Task GroupedPrice_IsSavedExactly(string price, string expected)
        {
            var result = await PreviewAndImportAsync(Utf8($"{Header}NEW-001,Valid,1,\"{price}\""));

            Assert.Empty(result.Errors);
            var saved = Assert.Single(Saved());
            Assert.Equal(decimal.Parse(expected, System.Globalization.CultureInfo.InvariantCulture), saved.UnitPrice);
        }

        // A UTF-8 BOM must not switch the reader back to replacing invalid bytes.
        [Fact]
        public async Task InvalidUtf8AfterBom_RejectsTheFile()
        {
            var file = Encoding.UTF8.GetPreamble()
                .Concat(Encoding.Latin1.GetBytes($"{Header}NEW-001,Th\u00E9 cups,1,1.00")).ToArray();

            Assert.Contains("not valid UTF-8", AssertFileRejected(await PreviewAndImportAsync(file)));
        }

        [Fact]
        public async Task InvalidUtf8LateInTheFile_SavesNothing()
        {
            var goodRows = string.Concat(Enumerable.Range(1, 2000).Select(i => $"NEW-{i},Valid,1,1.00\n"));
            var file = Encoding.Latin1.GetBytes($"{Header}{goodRows}LAST,Th\u00E9 cups,1,1.00");

            Assert.Contains("not valid UTF-8", AssertFileRejected(await PreviewAndImportAsync(file)));
            Assert.Empty(Saved());
        }

        // The clean row is saved whichever row comes first, and no lookalike item is created.
        [Theory]
        [InlineData("\t", true)]
        [InlineData("\t", false)]
        [InlineData("\u00A0", true)]
        public async Task SkuEndingInHiddenWhitespace_IsARowErrorAndTheCleanRowIsSaved(string suffix, bool hiddenFirst)
        {
            var hidden = $"\"SKU-001{suffix}\",Hidden,1,1.00";
            var clean = "SKU-001,Clean,2,1.00";
            var rows = hiddenFirst ? $"{hidden}\n{clean}" : $"{clean}\n{hidden}";

            var result = await PreviewAndImportAsync(Utf8(Header + rows));

            Assert.Equal(1, result.SuccessCount);
            var error = Assert.Single(result.Errors);
            Assert.Equal((hiddenFirst ? 2 : 3, "SKU"), (error.Row, error.Field));
            Assert.Contains("SKU ends with", error.Message);
            var saved = Assert.Single(Saved());
            Assert.Equal(("SKU-001", "Clean", 2), (saved.SKU, saved.Name, saved.Quantity));
        }

        private static byte[] Utf8(string text) => Encoding.UTF8.GetBytes(text);

        private static string AssertFileRejected(ImportResult result)
        {
            Assert.Equal(0, result.SuccessCount);
            var error = Assert.Single(result.Errors);
            Assert.Equal("File", error.Field);
            return error.Message;
        }

        // Preview and import must report the same counts and errors.
        private async Task<ImportResult> PreviewAndImportAsync(byte[] file)
        {
            var preview = await CreateService().ValidateInventoryItemsAsync(new MemoryStream(file));
            var import = await CreateService().ImportInventoryItemsAsync(new MemoryStream(file));

            Assert.Equal((preview.SuccessCount, preview.ErrorCount), (import.SuccessCount, import.ErrorCount));
            Assert.Equal(
                preview.Errors.Select(e => (e.Row, e.Field, e.Message)),
                import.Errors.Select(e => (e.Row, e.Field, e.Message)));
            return import;
        }

        private CsvImportService CreateService() =>
            new(TestDbContextFactory.Create(_dbName), NullLogger<CsvImportService>.Instance);

        private List<InventoryItem> Saved()
        {
            using var context = TestDbContextFactory.Create(_dbName);
            return context.InventoryItems.ToList();
        }
    }
}
