# Architecture

## Overview

The system is a modular monolith in a monorepo: one NestJS API and one React single-page app. A single deployable backend lets a financial operation run in one database transaction without distributed coordination.

This document describes what is implemented. It grows as features are added.

## Request handling

1. The logger assigns a request ID. It reuses an incoming `X-Request-Id` made of 8 to 64 letters, digits, `-` or `_`, and otherwise generates a UUID. The ID is returned in the response header, in error bodies and in logs.
2. Helmet sets security headers, and CORS allows only the configured origins.
3. Global guards require a valid access token, except on public routes, and then check roles. See [authentication.md](authentication.md).
4. A global validation pipe checks input DTOs and rejects unknown properties.
5. A global exception filter converts every failure to one response format. Unexpected errors are logged in full, but clients receive only a generic message. Lost connections, deadlocks and similar database conditions give `503 TEMPORARILY_UNAVAILABLE`, so clients know that a retry can succeed.

`backend/src/app.setup.ts` holds this configuration and is shared by the server and the end-to-end tests.

## Configuration

`backend/src/config/environment.ts` defines and validates all environment variables. Startup fails if a value is missing or malformed. Error messages name the variable and the rule but omit the rejected value.

## Data stores

PostgreSQL holds all durable data and is the only source of financial truth. [database/schema.md](database/schema.md) describes the tables, integrity rules and accounting conventions. TypeORM uses a bounded connection pool, never changes the schema by itself, and closes the pool on shutdown.

Redis is for disposable data only and must never authorize spending. The API starts and keeps running without it: commands fail immediately while the client reconnects in the background.

## Health

- **Liveness** (`/api/v1/health/live`) reports only that the process responds, so a database outage does not trigger pointless restarts.
- **Readiness** (`/api/v1/health/ready`) queries PostgreSQL and Redis with a two-second limit and returns 503 if either is unreachable. Causes are logged, not returned.

At startup, the API retries the PostgreSQL connection up to five times and then exits.

## Logging

Pino writes JSON logs, or readable output in development. Authorization headers, cookies, passwords and tokens are redacted, as are the bound values and row details in database errors. Health checks are excluded from request logs.

## Frontend

The browser calls the API through the same origin. In development, Vite forwards `/api` to the backend. Colours are CSS variables that follow the operating system's light or dark setting.
