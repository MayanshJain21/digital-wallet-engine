# Digital Wallet & Transaction Engine

A simulated INR wallet platform designed around a double-entry ledger, with an emphasis on financial correctness: atomic transactions, concurrency control and idempotent APIs.

> All money is simulated. The project does not connect to payment gateways or bank accounts.

## Status

The foundation and database schema are in place. Financial features are not implemented yet.

| Area                                                             | Status    |
| ---------------------------------------------------------------- | --------- |
| API foundation: configuration, logging, error handling, API docs | Available |
| Web app foundation: landing page with live API status            | Available |
| PostgreSQL schema with migrations and ledger integrity rules     | Available |
| Redis connection and health checks                               | Available |
| Authentication and wallets                                       | Planned   |
| Deposits, transfers, withdrawals and reversals                   | Planned   |
| Fraud rules, notifications and dashboards                        | Planned   |

## Technology

| Layer    | Tools                                                                     |
| -------- | ------------------------------------------------------------------------- |
| Backend  | Node.js 24, NestJS 11, TypeScript 6, TypeORM, Pino, Swagger               |
| Data     | PostgreSQL 18, Redis 8, Docker Compose                                    |
| Frontend | React 19, Vite 8, Tailwind CSS 4, shadcn/ui conventions                   |
| Quality  | Jest, Supertest, Testcontainers, Vitest, ESLint, Prettier, GitHub Actions |

## Repository structure

```
backend/              NestJS API
  src/common/         Errors, logging, validation and money handling
  src/config/         Environment loading and validation
  src/database/       Connection settings and migrations
  src/health/         Health endpoints
  src/redis/          Shared Redis connection
  src/users/          User and role entities
  src/wallets/        Wallet entity
  src/transactions/   Transaction entity
  src/ledger/         Ledger account and entry entities
  test/               End-to-end and database integration tests
frontend/             React single-page app
docs/                 Technical documentation
infrastructure/       Infrastructure configuration
scripts/              Development scripts
docker-compose.yml    Local PostgreSQL and Redis
```

See [docs/architecture.md](docs/architecture.md) for the system design and [docs/database/schema.md](docs/database/schema.md) for the data model and accounting conventions.

## Getting started

Requirements: Node.js 24.11 or later, npm 11 or later, and Docker Desktop (running).

1. Install dependencies and create the environment file:

   ```powershell
   npm ci
   Copy-Item .env.example .env
   ```

2. Set your own `DATABASE_PASSWORD` and `REDIS_PASSWORD` in `.env`. PostgreSQL stores its password when the volume is first created, so choose it before the next step.

3. Start PostgreSQL and Redis, create the schema, and run the apps:

   ```powershell
   npm run infra:up
   npm run migration:run
   npm run dev
   ```

| URL                                       | Purpose    |
| ----------------------------------------- | ---------- |
| http://localhost:5173                     | Web app    |
| http://localhost:3000/api/v1/health/ready | API health |
| http://localhost:3000/api/docs            | Swagger UI |

## Infrastructure

| Command                         | Purpose                                                     |
| ------------------------------- | ----------------------------------------------------------- |
| `npm run infra:up`              | Start PostgreSQL and Redis, and wait until both are healthy |
| `docker compose ps`             | Show container status                                       |
| `docker compose logs -f`        | Follow container logs                                       |
| `npm run infra:down`            | Stop the containers and keep the data                       |
| `docker compose down --volumes` | Stop the containers and **permanently delete** the data     |

Ports are published on `127.0.0.1` only. If 5432 or 6379 is already in use, change `DATABASE_PORT` or `REDIS_PORT` in `.env`.

## Database migrations

| Command                    | Purpose                                                                  |
| -------------------------- | ------------------------------------------------------------------------ |
| `npm run migration:run`    | Apply pending migrations                                                 |
| `npm run migration:show`   | List migrations and whether they are applied                             |
| `npm run migration:revert` | Roll back the most recent migration, **deleting the data in its tables** |

Migrations never run automatically when the API starts.

## Configuration

The API validates its environment at startup and exits with a list of problems if anything is invalid.

| Variable            | Required | Default       | Description                                     |
| ------------------- | -------- | ------------- | ----------------------------------------------- |
| `NODE_ENV`          | No       | `development` | `development`, `test` or `production`           |
| `PORT`              | No       | `3000`        | API port                                        |
| `LOG_LEVEL`         | No       | `info`        | Pino log level                                  |
| `CORS_ORIGINS`      | Yes      |               | Comma-separated origins allowed to call the API |
| `SWAGGER_ENABLED`   | No       | `false`       | Serves Swagger UI when `true`                   |
| `DATABASE_HOST`     | No       | `localhost`   | PostgreSQL host                                 |
| `DATABASE_PORT`     | No       | `5432`        | PostgreSQL port                                 |
| `DATABASE_NAME`     | Yes      |               | Database name                                   |
| `DATABASE_USER`     | Yes      |               | Database user                                   |
| `DATABASE_PASSWORD` | Yes      |               | Database password                               |
| `DATABASE_POOL_MAX` | No       | `10`          | Maximum connections per API process             |
| `REDIS_HOST`        | No       | `localhost`   | Redis host                                      |
| `REDIS_PORT`        | No       | `6379`        | Redis port                                      |
| `REDIS_PASSWORD`    | Yes      |               | Redis password                                  |

The development web server forwards `/api` to port 3000. If you change `PORT`, update the proxy in `frontend/vite.config.ts`.

## API

| Method | Path                   | Description                                                        |
| ------ | ---------------------- | ------------------------------------------------------------------ |
| GET    | `/api/v1/health/live`  | Reports that the process is running                                |
| GET    | `/api/v1/health/ready` | Returns 200 when PostgreSQL and Redis are reachable, otherwise 503 |

A readiness response names each dependency without exposing connection details:

```json
{
  "status": "unavailable",
  "checks": { "postgres": "up", "redis": "down" },
  "timestamp": "2026-01-01T00:00:00.000Z"
}
```

Errors use one format:

```json
{
  "statusCode": 404,
  "code": "NOT_FOUND",
  "message": "Cannot GET /api/v1/missing",
  "path": "/api/v1/missing",
  "requestId": "7b0c1b0e-6f0e-4a57-9d3f-0f2f5f0f8f11",
  "timestamp": "2026-01-01T00:00:00.000Z"
}
```

Validation errors also include a `details` array listing each invalid field.

## Development commands

| Command                                        | Purpose                                      |
| ---------------------------------------------- | -------------------------------------------- |
| `npm run dev`                                  | Run the API and web app together             |
| `npm run build`                                | Build both apps                              |
| `npm test`                                     | Run all tests (needs Docker)                 |
| `npm run test:unit --workspace backend`        | Run backend unit tests (no Docker)           |
| `npm run test:integration --workspace backend` | Run backend integration tests (needs Docker) |
| `npm run lint`                                 | Run ESLint                                   |
| `npm run typecheck`                            | Check types                                  |
| `npm run format`                               | Format all files                             |

Integration tests start their own disposable PostgreSQL and Redis containers and never touch the development database.

GitHub Actions runs formatting, linting, type checks, tests and builds for pushes to `main` and for pull requests.
