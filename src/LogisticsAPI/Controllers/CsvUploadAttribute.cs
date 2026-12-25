using System.Net;
using LogisticsAPI.Data;
using LogisticsAPI.Services;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;

namespace LogisticsAPI.Controllers
{
    /// <summary>Refuses a CSV upload that is too large, before any of it is read.</summary>
    [AttributeUsage(AttributeTargets.Method)]
    public class CsvUploadAttribute : Attribute, IAsyncResourceFilter
    {
        private const int MaxBytes = 1_000_000;
        private const int FormOverhead = 10_000; // The multipart headers around the file.
        public const int MaxDemoRows = 10_000;

        public async Task OnResourceExecutionAsync(ResourceExecutingContext context, ResourceExecutionDelegate next)
        {
            var http = context.HttpContext;
            if (http.Request.ContentLength > MaxBytes + FormOverhead)
                throw new RefusedException("The file is larger than 1 MB. Split it into smaller files.",
                    HttpStatusCode.RequestEntityTooLarge);

            // For an upload that does not state its size, the server stops reading at the limit.
            var limit = http.Features.Get<IHttpMaxRequestBodySizeFeature>();
            if (limit is { IsReadOnly: false }) limit.MaxRequestBodySize = MaxBytes + FormOverhead;

            // Anyone can upload to the public demo, again and again, and the reports load every row.
            var services = http.RequestServices;
            if (services.GetRequiredService<IConfiguration>().GetValue<bool>("Demo:GuestAccess"))
            {
                var database = services.GetRequiredService<ApplicationDbContext>();
                if (await database.InventoryItems.CountAsync() + await database.StockMovements.CountAsync()
                    + await database.Reservations.CountAsync() >= MaxDemoRows)
                    throw new RefusedException("This demo is full. It keeps at most 10,000 items, stock movements and reservations.");
            }

            await next();
        }
    }
}
