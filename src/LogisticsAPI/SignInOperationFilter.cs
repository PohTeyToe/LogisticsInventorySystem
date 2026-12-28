using Microsoft.AspNetCore.Authorization;
using Microsoft.OpenApi;
using Swashbuckle.AspNetCore.SwaggerGen;

namespace LogisticsAPI
{
    /// <summary>Marks each documented endpoint that needs a sign-in, so /swagger sends the token with it.</summary>
    public class SignInOperationFilter : IOperationFilter
    {
        public const string Scheme = "Bearer";

        public void Apply(OpenApiOperation operation, OperationFilterContext context)
        {
            if (context.ApiDescription.ActionDescriptor.EndpointMetadata.OfType<IAuthorizeData>().Any())
                operation.Security = [new() { [new OpenApiSecuritySchemeReference(Scheme, context.Document)] = [] }];
        }
    }
}
