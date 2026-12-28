FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY src/LogisticsAPI/LogisticsAPI.csproj src/LogisticsAPI/
RUN dotnet restore src/LogisticsAPI/LogisticsAPI.csproj
COPY . .
RUN dotnet publish src/LogisticsAPI/LogisticsAPI.csproj -c Release -o /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS final
WORKDIR /app
RUN mkdir -p /app/data
COPY --from=build /app/publish .
ENV ASPNETCORE_URLS=http://+:8080
ENV ASPNETCORE_ENVIRONMENT=Development
# Development is for SQLite here. Its sign-in key is public, so never fall back to it.
# Without a Jwt__Secret each start makes a random private key, which signs everyone out on a restart.
ENV Jwt__Secret=""
# This image runs the public demo. Visitors may try it without an account, each in a private copy of the sample data.
ENV Demo__GuestAccess=true
# Render's proxy sets this header itself, so a caller cannot fake it.
ENV RateLimit__ClientAddressHeader=CF-Connecting-IP
ENTRYPOINT ["/bin/sh", "-c", "[ -n \"$Jwt__Secret\" ] || export Jwt__Secret=\"$(head -c 48 /dev/urandom | base64 -w0)\"; exec dotnet LogisticsAPI.dll"]
