using System.Text;
using Microsoft.IdentityModel.Tokens;

namespace LogisticsAPI.Services
{
    /// <summary>
    /// The key that signs and checks logins. Anyone who knows it can sign in as any user of any tenant.
    /// </summary>
    public static class SigningKey
    {
        private const string Setting = "Jwt:Secret";
        private const int MinimumBytes = 32; // HMAC-SHA256 refuses a shorter key at every sign-in.

        // For local work without setup. It stands in the public source, so Production never accepts it.
        private const string DevelopmentValue = "dev-jwt-secret-key-min-32-chars!!";

        /// <summary>Reads the key. Throws in Production when it is missing, too short or public. The message never holds the value.</summary>
        public static SymmetricSecurityKey Read(IConfiguration configuration, IHostEnvironment environment)
        {
            var value = configuration[Setting];
            if (environment.IsProduction() && FindProblem(environment, value?.Trim() ?? "") is { } problem)
            {
                throw new InvalidOperationException(
                    $"The API does not start in Production: the key that signs logins {problem}. Set the environment variable Jwt__Secret "
                    + "to a private random value of at least 32 characters, for example the output of: openssl rand -base64 48");
            }

            return new SymmetricSecurityKey(Encoding.UTF8.GetBytes(string.IsNullOrWhiteSpace(value) ? DevelopmentValue : value));
        }

        private static string? FindProblem(IHostEnvironment environment, string value)
        {
            if (value.Length == 0) return "is not set";
            if (value.Contains(DevelopmentValue)) return "is public, because it stands in the source code";
            if (IsInSettingsFile(environment, value)) return "is public, because it stands in a settings file (appsettings*.json)";
            if (Encoding.UTF8.GetByteCount(value) < MinimumBytes) return $"is shorter than {MinimumBytes} characters";
            return null;
        }

        // The settings files are part of the source code and are published with the API, also those that are not loaded.
        private static bool IsInSettingsFile(IHostEnvironment environment, string value) =>
            new[] { environment.ContentRootPath, AppContext.BaseDirectory }
                .SelectMany(folder => Directory.GetFiles(folder, "appsettings*.json"))
                .Any(file => new ConfigurationBuilder().AddJsonFile(file).Build()[Setting]?.Trim() == value);
    }
}
