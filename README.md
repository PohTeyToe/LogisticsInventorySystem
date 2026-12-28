# LogisticsInventorySystem

**[Open the live dashboard](https://logistics-dashboard-pi.vercel.app)**. No account needed: you get your own copy of the sample data to try.

[![API build and tests](https://github.com/PohTeyToe/LogisticsInventorySystem/actions/workflows/azure-deploy.yml/badge.svg)](https://github.com/PohTeyToe/LogisticsInventorySystem/actions/workflows/azure-deploy.yml)
[![Frontend CI](https://github.com/PohTeyToe/LogisticsInventorySystem/actions/workflows/frontend-ci.yml/badge.svg)](https://github.com/PohTeyToe/LogisticsInventorySystem/actions/workflows/frontend-ci.yml)
[![CodeQL](https://github.com/PohTeyToe/LogisticsInventorySystem/actions/workflows/codeql.yml/badge.svg)](https://github.com/PohTeyToe/LogisticsInventorySystem/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/github/license/PohTeyToe/LogisticsInventorySystem?style=flat-square)](LICENSE)

A multi-tenant logistics and inventory management platform built with ASP.NET Core and React. Tracks warehouses, inventory, suppliers, purchase orders, and stock movements with real-time updates via SignalR.

![Four products are low on the loading dock. A crane holds 25 masks, 30 hard hats and 40 gloves.](docs/images/dashboard.webp)

Four products are low, but only three need ordering. The masks already have a delivery hanging above them. The dock plays short rounds about the stock, including what happened to the power switches over the last two weeks and what a second order of masks would cost. The rounds marked **What if** are illustrations. Watching never changes the stock.

Grab a product to take over. Drag down to take some or up to put some back. The arrow keys do the same, one unit at a time, or ten with Shift. Pull a product’s dashed line to change its reorder level. Products at or below their line move onto the belt. The small pictures stay in fixed places. Hover, focus or tap one to see its name. Tap again or press Enter for its building, history, open orders and price. Tap a belt stack once to open its ticket.

Use the arrows to check each delivery. Pull the crane down to receive the entire order, one parcel at a time. The order slip shows the proposed quantities and total before you send. **Send order** buys only what is still short after expected deliveries, aiming for twice the reorder level. The API checks the count you saw before taking stock. Undo stays available after a reload in the same tab. The clock along the bottom looks back through the last two weeks. Pause stops the rounds, and the menu opens the rest of the system.

| | |
|-|-|
| ![Purchase orders hang on a rail from Pending to Delivered, each with the goods it brings](docs/images/purchase-orders.webp) | ![One warehouse at a time. A stack can be dragged to another building](docs/images/warehouses.webp) |
| ![The stock movements as a roll: in on the left, out on the right](docs/images/stock-movements.webp) | ![The items, the scarcest first](docs/images/items.webp) |

### Live Demo

| Service | URL |
|-|-|
| Dashboard | [logistics-dashboard-pi.vercel.app](https://logistics-dashboard-pi.vercel.app) |
| API (Swagger) | [logistics-inventory-api.onrender.com/swagger](https://logistics-inventory-api.onrender.com/swagger) |
| Health Check | [logistics-inventory-api.onrender.com/api/health](https://logistics-inventory-api.onrender.com/api/health) |

The API sleeps when nobody uses it, so the first visit can take a minute. The dock opens immediately with sample stock. It keeps your changes in this tab until your private copy is ready. After a few seconds you can also choose to work entirely in the browser. All data and accounts reset on every restart. The API runs on Render from the [`Dockerfile`](Dockerfile) in this folder, with SQLite inside the container, and deploys on each push to `main`. The dashboard runs on Vercel.

A visitor without an account gets a guest sign-in for four hours, with a private copy of the sample data. Guests cannot read the audit history. Their sign-in opens only the copy it was made for. Each new account also gets its own organisation with the sample data, so nobody who registers sees or changes the data of another. `Demo__GuestAccess=true` turns this on. It is off by default.

**Without the server.** A visitor who does not want to wait can start with saved sample data that stays in their browser. It follows the same rules as the API (see [`src/sample/adapter.ts`](src/logistics-dashboard/src/sample/adapter.ts)) and lasts four hours, like a guest's copy on the server. Signing in and importing a CSV file need the live server, and the page says so. Once the server has woken up, a button leads there. `npx vite build --mode sample` makes a site that never needs a server.

## Architecture

```mermaid
graph TB
    subgraph Frontend
        React[React 19 + TypeScript]
        Vite[Vite Dev Server]
    end

    subgraph API
        Controllers[REST Controllers]
        SignalRHub[SignalR Hub]
        Middleware[Tenant Middleware]
        EFCore[EF Core 10]
    end

    subgraph Data
        SQLite[(SQLite — live demo and dev)]
        SQLServer[(SQL Server — Docker Compose)]
    end

    subgraph Infrastructure
        Render[Render — API]
        Vercel[Vercel — Dashboard]
        Docker[Docker Compose]
    end

    React -->|REST + WebSocket| Controllers
    React -->|Real-time| SignalRHub
    Controllers --> Middleware --> EFCore
    EFCore --> SQLite
    EFCore --> SQLServer
    Controllers -.-> Render
    React -.-> Vercel
    Docker -.-> SQLServer
    Docker -.-> Controllers
    Docker -.-> React
```

## Features

- **Multi-tenant isolation** — all data scoped by tenant ID via EF Core global query filters
- **Real-time inventory updates** — SignalR pushes stock changes to connected dashboard clients
- **Purchase order pipeline** — full lifecycle workflow: Pending → Approved → Shipped → Delivered
- **Loading dock** — move stock, adjust reorder levels, send orders and receive deliveries with a mouse, a finger or the keyboard
- **Warehouse management** — multiple warehouses with capacity tracking and utilization metrics. Drag a stack to another building to transfer it
- **Stock movements** — IN, OUT and ADJUSTMENT records. A delivered order, an edited quantity and a CSV import each add one
- **CSV bulk import** — upload inventory data with row-level validation and error reporting
- **Analytics dashboard** — ABC analysis, movement trends, top movers
- **Reports** — inventory valuation by category/warehouse, low-stock alerts, PDF/CSV export
- **JWT authentication** — register, login, token refresh with protected routes
- **Command palette** — Ctrl+K quick navigation across the entire application
- **Rate limiting** — 100 requests/minute per visitor, fixed-window policy on all API endpoints
- **Docker-ready** — single `docker compose up` for SQL Server, API, and frontend

## Tech Stack

| Layer | Technology |
|-|-|
| Frontend | React 19, TypeScript 5.9, Vite 7, TanStack Query, Recharts, CSS Modules |
| Backend | ASP.NET Core 10.0, Entity Framework Core, SignalR, Serilog |
| Database | SQLite (live demo and dev), SQL Server 2022 (Docker Compose) |
| Testing | xUnit (281 cases), Vitest + RTL (576 tests), Playwright E2E |
| CI/CD | GitHub Actions for the checks, Render for the API, Vercel for the dashboard |
| Tooling | Docker Compose, Makefile, Dependabot, CodeQL, Claude AI review |

## Getting Started

### Prerequisites

- [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10.0)
- [Node.js 20+](https://nodejs.org/)
- [Docker](https://www.docker.com/) (optional, for containerized dev)

### Run with Docker

```bash
git clone https://github.com/PohTeyToe/LogisticsInventorySystem.git
cd LogisticsInventorySystem
docker compose up -d
```

| Service | URL |
|-|-|
| Frontend | http://localhost:3000 |
| API | http://localhost:7001 |
| SQL Server | localhost:1433 |

### Run Locally

```bash
git clone https://github.com/PohTeyToe/LogisticsInventorySystem.git
cd LogisticsInventorySystem

# Install frontend dependencies
cd src/logistics-dashboard && npm install && cd ../..

# Start both API and frontend with hot reload
mkdir -p src/LogisticsAPI/data
make dev
```

The API starts on `http://localhost:5081` (SQLite, no database setup needed) and the React dashboard on `http://localhost:5173`.

### Verify

```bash
make test       # All tests (API + frontend)
make build      # Production build
make lint       # Lint frontend
```

The browser tests need the API on port 5081. They make a new account for each run:

```bash
cd src/logistics-dashboard && npm run test:e2e
```

## API Endpoints

All endpoints except sign-in and the health check need a token from `/api/Auth`, sent as `Authorization: Bearer`. The token also says whose data a request sees. The `X-Tenant-Id` header is optional, and one that names another tenant than the token is refused. Responses use camelCase JSON. Full interactive docs at [`/swagger`](https://logistics-inventory-api.onrender.com/swagger). To try requests there, run `POST /api/Auth/guest`, then paste its token under **Authorize**.

| Resource | Base Path | Operations |
|-|-|-|
| Auth | `/api/Auth` | Register, login, token refresh |
| Inventory | `/api/Inventory` | CRUD, search, low-stock alerts |
| Categories | `/api/Category` | CRUD |
| Warehouses | `/api/Warehouse` | CRUD, utilization metrics |
| Suppliers | `/api/Supplier` | CRUD, performance metrics |
| Purchase Orders | `/api/PurchaseOrder` | CRUD, status workflow |
| Stock Movements | `/api/StockMovement` | Create, query history, transfers, undo once |
| Reports | `/api/Report` | Valuation and low stock |
| Audit Log | `/api/AuditLog` | Query entity change history |
| Import | `/api/Import` | CSV bulk import with validation |
| Health | `/api/health` | Health check |

**Inventory CSV imports**

Include exactly one each of `SKU`, `Name`, `Quantity` and `UnitPrice`. `Description`, `Location`, `Category` and `Warehouse` are optional. Match the spelling and case. Omitting `Description` or `Location` preserves its current value. An empty cell clears it. `Category` and `Warehouse` take the name of an existing one. An unknown name is a row error, and an empty cell changes nothing. The CSV export of the items page has these columns. An explicit numeric zero is valid.

An upload holds at most 1 MB and 2,000 rows, for reservations too. The public demo also stops taking uploads once a copy has 10,000 items, stock movements and reservations.

Preview and import reject uneven rows and repeated mapped columns. For duplicate SKUs in one file, the first valid row takes precedence and later duplicates are reported. The comparison ignores case and trailing spaces, there and with the items you already have.

**Warehouse transfers**

`POST /api/StockMovement`, `POST /api/PurchaseOrder` and `PUT /api/PurchaseOrder/{id}/status` accept a `requestId`, a number that the client makes up for each write. It is saved in the same transaction. The same number again returns what came of the first one and does nothing, so a client that got no answer can send the request again. `POST /api/StockMovement/{id}/reverse` puts back what a movement has taken out, and a unique index allows that once. `expectedStock` on a movement refuses it when the stock has changed.

`POST /api/StockMovement/transfer` moves the whole quantity of one SKU. Set `quantity` to the current stock at the source warehouse. A partial transfer returns HTTP 400 and leaves the item and movement history unchanged.

A successful transfer keeps the same item ID, SKU and quantity. Existing order lines still point to that item. The old shelf and zone are cleared, so assign a new location at the destination.

**When a save fails**

HTTP 400 with a reason, or HTTP 409, means that nothing was saved. HTTP 500 after a save means that the API does not know. Check the history before you send it again.

SignalR hub: `/hubs/inventory`

## Project Structure

```
LogisticsInventorySystem/
├── src/
│   ├── LogisticsAPI/              # ASP.NET Core 10.0 Web API
│   │   ├── Controllers/           # REST endpoints
│   │   ├── Data/                  # EF Core context, migrations, seed data
│   │   ├── Models/                # Entity models and DTOs
│   │   ├── Middleware/            # Tenant resolution, rate limiting
│   │   ├── Services/              # Business logic layer
│   │   ├── Hubs/                  # SignalR real-time hub
│   │   └── Program.cs            # Entry point, DI, middleware pipeline
│   ├── logistics-dashboard/       # React 19 + TypeScript frontend
│   │   └── src/
│   │       ├── components/        # Shared UI and the interactive loading dock in `dock/`
│   │       ├── pages/             # One file per route
│   │       ├── sample/            # Answers without a server, from saved sample data
│   │       ├── hooks/             # TanStack Query hooks, custom hooks
│   │       ├── contexts/          # Auth + SignalR React contexts
│   │       ├── api/               # Axios client with interceptors
│   │       └── styles/            # CSS variables and theme system
│   └── LogisticsUI/               # Blazor Server frontend (legacy)
├── tests/LogisticsAPI.Tests/      # 281 xUnit cases (124 [Fact] + 34 [Theory])
├── design-proposals/              # UI design direction mockups
├── docker-compose.yml             # SQL Server + API + Frontend
├── Makefile                       # Dev automation commands
└── .github/workflows/             # CI/CD pipelines
```

## Development

### Makefile Commands

| Command | Description |
|-|-|
| `make dev` | Run API and frontend concurrently |
| `make dev-api` | Run .NET API only |
| `make dev-frontend` | Run React dev server only |
| `make test` | Run all tests (API + frontend) |
| `make test-api` | Run xUnit tests |
| `make test-frontend` | Run Vitest tests |
| `make build` | Build everything |
| `make lint` | Lint React frontend |
| `make docker-up` | Start Docker Compose stack |
| `make docker-down` | Stop Docker Compose stack |

### Conventions

- **CSS:** CSS variables from `theme.css` only — no hardcoded colors. All components use CSS Modules.
- **Yellow:** `--reorder` means "at or below the reorder level" on every page, and nothing else.
- **API changes:** New endpoints need a controller action, xUnit test, and a frontend TanStack Query hook.
- **Branching:** Feature branches (`feat/`, `fix/`, `chore/`) with squash-merge PRs into main.
- **PR titles:** [Conventional Commits](https://www.conventionalcommits.org/) — `feat:`, `fix:`, `chore:`, `refactor:`, etc.
- **Multi-tenancy:** All new entities must include `TenantId` and respect the global query filter.

### CI/CD Pipeline

| Workflow | Trigger | What it does |
|-|-|-|
| [API checks](/.github/workflows/azure-deploy.yml) | Push to main (API paths) | Build and test the API. It can also deploy to Azure by hand, but the Azure site it was made for is gone |
| [Frontend CI](/.github/workflows/frontend-ci.yml) | Push/PR (frontend paths) | Lint, typecheck, test, build |
| [Claude Review](/.github/workflows/claude-review.yml) | PR opened | AI code review via Claude |
| [CodeQL](/.github/workflows/codeql.yml) | PR + weekly | Security scanning (C#, JS/TS) |
| [Commit Lint](/.github/workflows/commit-lint.yml) | PR | Validate conventional commit titles |

Dependabot keeps NuGet, npm, Actions, and Docker dependencies current. All workflows use concurrency groups to cancel stale runs.

Full pipeline docs: [`.github/CI_CD.md`](/.github/CI_CD.md)

## Contributing

1. Fork the repo and create a feature branch from `main`
2. Follow the conventions above
3. Run `make test` and `make lint` before pushing
4. Open a PR — CI and Claude review run automatically
5. Address feedback, then request merge

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for detailed guidelines.

## License

This project is licensed under the [MIT License](LICENSE).
