using System.Net;
using System.Text.Json;
using LogisticsAPI.Services;
using Microsoft.EntityFrameworkCore;

namespace LogisticsAPI.Middleware
{
    public class ErrorHandlingMiddleware
    {
        private readonly RequestDelegate _next;
        private readonly ILogger<ErrorHandlingMiddleware> _logger;

        public ErrorHandlingMiddleware(RequestDelegate next, ILogger<ErrorHandlingMiddleware> logger)
        {
            _next = next;
            _logger = logger;
        }

        public async Task InvokeAsync(HttpContext context)
        {
            try
            {
                await _next(context);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "An unhandled exception occurred");
                await HandleExceptionAsync(context, ex);
            }
        }

        private static async Task HandleExceptionAsync(HttpContext context, Exception exception)
        {
            // Only a refusal carries text for the user. Any other message can come from the database.
            var (statusCode, message) = exception switch
            {
                RefusedException => (HttpStatusCode.BadRequest, exception.Message),
                DbUpdateConcurrencyException =>
                    (HttpStatusCode.Conflict, "The record changed while you were editing. Reload and try again."),
                _ when HttpMethods.IsGet(context.Request.Method) =>
                    (HttpStatusCode.InternalServerError, "The server had a problem. Try again later."),
                _ => (HttpStatusCode.InternalServerError,
                    "The server had a problem, so this may or may not have been saved. Check the history before you try again.")
            };

            context.Response.ContentType = "application/json";
            context.Response.StatusCode = (int)statusCode;
            await context.Response.WriteAsync(JsonSerializer.Serialize(message));
        }
    }

    public static class ErrorHandlingMiddlewareExtensions
    {
        public static IApplicationBuilder UseErrorHandling(this IApplicationBuilder builder)
        {
            return builder.UseMiddleware<ErrorHandlingMiddleware>();
        }
    }
}
