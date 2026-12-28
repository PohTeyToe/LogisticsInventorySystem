# Contributing to LogisticsInventorySystem

## Prerequisites

- .NET 10 SDK
- SQLite for local development or SQL Server for Docker Compose
- Node.js 18+ (for any frontend tooling)

## Development Setup

1. Clone the repository.
2. From the repository root, run `mkdir -p src/LogisticsAPI/data` and `dotnet run --project src/LogisticsAPI`.
3. Open `http://localhost:5081/swagger`.

The API creates a missing SQLite database on startup and reuses an existing file.
Leave the file in place when upgrading from .NET 8. Startup uses `EnsureCreatedAsync`,
so it doesn't run migrations or add a migration history table to an existing database.

## Running Tests

```bash
# All tests
dotnet test

# With coverage
dotnet test --collect:"XPlat Code Coverage"

# Specific test project
dotnet test tests/LogisticsAPI.Tests
```

## Code Style

- Follow .NET naming conventions (PascalCase for public members)
- Use nullable reference types (`#nullable enable`)
- Commit messages: conventional commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`)

## Pull Request Process

1. Create a feature branch from `main`
2. Write unit tests for new functionality
3. Ensure all tests pass: `dotnet test`
4. Update Swagger annotations if adding/changing API endpoints
5. Submit a PR with a description of the changes
