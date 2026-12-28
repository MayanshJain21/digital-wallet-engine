# Digital Wallet & Transaction Engine

A simulated INR wallet platform designed around a double-entry ledger, with an emphasis on financial correctness: atomic transactions, concurrency control and idempotent APIs.

> All money is simulated. The project does not connect to payment gateways or bank accounts.

## Status

The project foundation is in place. Financial features are not implemented yet.

| Area                                                             | Status    |
| ---------------------------------------------------------------- | --------- |
| API foundation: configuration, logging, error handling, API docs | Available |
| Web app foundation: landing page with live API status            | Available |
| Database and local infrastructure                                | Planned   |
| Authentication and wallets                                       | Planned   |
| Ledger, deposits, transfers, withdrawals and reversals           | Planned   |
| Fraud rules, notifications and dashboards                        | Planned   |

## Technology

| Layer    | Tools                                                     |
| -------- | --------------------------------------------------------- |
| Backend  | Node.js 24, NestJS 11, TypeScript 6, Pino, Swagger        |
| Frontend | React 19, Vite 8, Tailwind CSS 4, shadcn/ui conventions   |
| Quality  | Jest, Supertest, Vitest, ESLint, Prettier, GitHub Actions |

## Repository structure

```
backend/            NestJS API
  src/common/       Error handling, logging and validation shared by all modules
  src/config/       Environment loading and validation
  src/health/       Health endpoint
  test/             End-to-end tests
frontend/           React single-page app
  src/app/          Pages
  src/components/   Reusable UI components
  src/features/     Feature-specific components and hooks
docs/               Technical documentation
infrastructure/     Infrastructure configuration
scripts/            Development scripts
```

See [docs/architecture.md](docs/architecture.md) for design details.

## Getting started

Requirements: Node.js 24.11 or later and npm 11 or later.

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
```

| URL                                      | Purpose    |
| ---------------------------------------- | ---------- |
| http://localhost:5173                    | Web app    |
| http://localhost:3000/api/v1/health/live | API health |
| http://localhost:3000/api/docs           | Swagger UI |

## Configuration

The API validates its environment at startup and exits with a list of problems if anything is invalid.

| Variable          | Required | Default       | Description                                     |
| ----------------- | -------- | ------------- | ----------------------------------------------- |
| `NODE_ENV`        | No       | `development` | `development`, `test` or `production`           |
| `PORT`            | No       | `3000`        | API port                                        |
| `LOG_LEVEL`       | No       | `info`        | Pino log level                                  |
| `CORS_ORIGINS`    | Yes      |               | Comma-separated origins allowed to call the API |
| `SWAGGER_ENABLED` | No       | `false`       | Serves Swagger UI when `true`                   |

The development web server forwards `/api` to port 3000. If you change `PORT`, update the proxy in `frontend/vite.config.ts`.

## API

| Method | Path                  | Description                         |
| ------ | --------------------- | ----------------------------------- |
| GET    | `/api/v1/health/live` | Reports that the process is running |

Every error uses the same format:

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

| Command             | Purpose                          |
| ------------------- | -------------------------------- |
| `npm run dev`       | Run the API and web app together |
| `npm run build`     | Build both apps                  |
| `npm test`          | Run all tests                    |
| `npm run lint`      | Run ESLint                       |
| `npm run typecheck` | Check types                      |
| `npm run format`    | Format all files                 |

GitHub Actions runs formatting, linting, type checks, tests and builds for pushes to `main` and for pull requests.
