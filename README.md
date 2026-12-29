# Digital Wallet & Transaction Engine

A simulated INR wallet platform designed around a double-entry ledger, with an emphasis on financial correctness: atomic transactions, concurrency control and idempotent APIs.

> All money is simulated. The project does not connect to payment gateways or bank accounts.

## Status

Authentication, wallets, the double-entry ledger, deposits, transfers and withdrawals are in place. Reversals are not implemented yet.

| Area                                                                         | Status    |
| ---------------------------------------------------------------------------- | --------- |
| API foundation: configuration, logging, error handling, API docs             | Available |
| Web app foundation: landing page with live API status                        | Available |
| PostgreSQL schema with migrations and ledger integrity rules                 | Available |
| Redis connection and health checks                                           | Available |
| Authentication and role-based access (API only)                              | Available |
| Wallets: automatic creation, balance and recipient lookup (API only)         | Available |
| Double-entry ledger, deposits, transfers, withdrawals and history (API only) | Available |
| Reversals and reconciliation                                                 | Planned   |
| Fraud rules, notifications and dashboards                                    | Planned   |

## Technology

| Layer    | Tools                                                                         |
| -------- | ----------------------------------------------------------------------------- |
| Backend  | Node.js 24, NestJS 11, TypeScript 6, TypeORM, Passport, Argon2, Pino, Swagger |
| Data     | PostgreSQL 18, Redis 8, Docker Compose                                        |
| Frontend | React 19, Vite 8, Tailwind CSS 4, shadcn/ui conventions                       |
| Quality  | Jest, Supertest, Testcontainers, Vitest, ESLint, Prettier, GitHub Actions     |

## Repository structure

```
backend/              NestJS API
  src/auth/           Sign-in, sessions and guards
  src/cli/            Command-line tools
  src/common/         Errors, logging, validation and money handling
  src/config/         Environment loading and validation
  src/database/       Connection settings and migrations
  src/health/         Health endpoints
  src/redis/          Shared Redis connection
  src/rate-limiting/  Rate limits shared by all modules
  src/users/          Users and roles
  src/wallets/        Wallet creation and read endpoints
  src/transactions/   Posting engine, money movements and history
  src/idempotency/    Safe retries for financial requests
  src/ledger/         Double-entry ledger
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

2. Edit `.env`:

   - Set your own `DATABASE_PASSWORD` and `REDIS_PASSWORD`. PostgreSQL stores its password when the volume is first created, so choose it before the next step.
   - Set `JWT_ACCESS_SECRET`. The API does not start without it. Generate one with:

     ```powershell
     node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
     ```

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

### Create an administrator

Public registration only creates regular users. Administrators are created from the command line, after the migrations have run:

```powershell
$env:ADMIN_EMAIL = 'admin@example.com'
$env:ADMIN_FULL_NAME = 'Platform Admin'
$env:ADMIN_PASSWORD = [Net.NetworkCredential]::new('', (Read-Host 'Admin password' -AsSecureString)).Password
npm run admin:create
Remove-Item Env:ADMIN_PASSWORD
```

The prompt keeps the password out of your command history; do not store it in `.env`. Passwords need 12 to 128 characters. Running the command again changes nothing, and it refuses to promote an existing regular account.

### Upgrade an existing database

Users who registered before wallets were introduced need one. After running the migrations, create the missing wallets:

```powershell
npm run wallets:backfill
```

It is safe to run more than once.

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

| Variable                      | Required | Default              | Description                                                                  |
| ----------------------------- | -------- | -------------------- | ---------------------------------------------------------------------------- |
| `NODE_ENV`                    | No       | `development`        | `development`, `test` or `production`                                        |
| `PORT`                        | No       | `3000`               | API port                                                                     |
| `LOG_LEVEL`                   | No       | `info`               | Pino log level                                                               |
| `CORS_ORIGINS`                | Yes      |                      | Comma-separated origins allowed to call the API                              |
| `SWAGGER_ENABLED`             | No       | `false`              | Serves Swagger UI when `true`                                                |
| `DATABASE_HOST`               | No       | `localhost`          | PostgreSQL host                                                              |
| `DATABASE_PORT`               | No       | `5432`               | PostgreSQL port                                                              |
| `DATABASE_NAME`               | Yes      |                      | Database name                                                                |
| `DATABASE_USER`               | Yes      |                      | Database user                                                                |
| `DATABASE_PASSWORD`           | Yes      |                      | Database password                                                            |
| `DATABASE_POOL_MAX`           | No       | `10`                 | Maximum connections per API process                                          |
| `REDIS_HOST`                  | No       | `localhost`          | Redis host                                                                   |
| `REDIS_PORT`                  | No       | `6379`               | Redis port                                                                   |
| `REDIS_PASSWORD`              | Yes      |                      | Redis password                                                               |
| `JWT_ACCESS_SECRET`           | Yes      |                      | Signs access tokens. At least 32 characters.                                 |
| `JWT_ACCESS_TTL_SECONDS`      | No       | `900`                | Access token lifetime, 60 to 3600                                            |
| `JWT_ISSUER`                  | No       | `digital-wallet-api` | Expected token issuer                                                        |
| `JWT_AUDIENCE`                | No       | `digital-wallet-web` | Expected token audience                                                      |
| `REFRESH_TOKEN_TTL_DAYS`      | No       | `7`                  | Session lifetime, 1 to 30 days                                               |
| `COOKIE_SECURE`               | No       | `true`               | Sends the refresh cookie over HTTPS only. Cannot be `false` in production.   |
| `AUTH_RATE_LIMIT_PER_CLIENT`  | No       | `10`                 | Attempts per client address per minute, for each of sign-in and registration |
| `AUTH_RATE_LIMIT_PER_ACCOUNT` | No       | `20`                 | Sign-in attempts per account per 15 minutes                                  |
| `RECIPIENT_LOOKUP_RATE_LIMIT` | No       | `20`                 | Recipient lookups per user per minute                                        |
| `TRUST_PROXY_HOPS`            | No       | `0`                  | Number of reverse proxies in front of the API                                |

The development web server forwards `/api` to port 3000. If you change `PORT`, update the proxy in `frontend/vite.config.ts`.

## API

| Method | Path                                        | Description                                                        |
| ------ | ------------------------------------------- | ------------------------------------------------------------------ |
| GET    | `/api/v1/health/live`                       | Reports that the process is running                                |
| GET    | `/api/v1/health/ready`                      | Returns 200 when PostgreSQL and Redis are reachable, otherwise 503 |
| POST   | `/api/v1/auth/register`                     | Creates a user                                                     |
| POST   | `/api/v1/auth/login`                        | Signs in                                                           |
| POST   | `/api/v1/auth/refresh`                      | Exchanges the refresh cookie for new tokens                        |
| POST   | `/api/v1/auth/logout`                       | Ends the session                                                   |
| GET    | `/api/v1/auth/me`                           | Returns the signed-in user. Needs an access token.                 |
| GET    | `/api/v1/wallets/me`                        | Returns your wallet                                                |
| GET    | `/api/v1/wallets/me/balance`                | Returns your balance                                               |
| GET    | `/api/v1/wallets/me/status`                 | Returns your wallet's status                                       |
| GET    | `/api/v1/wallets/recipients/{walletNumber}` | Confirms the name behind a wallet number                           |
| POST   | `/api/v1/transactions/deposit`              | Adds simulated money to your wallet                                |
| POST   | `/api/v1/transactions/transfer`             | Sends simulated money to another wallet                            |
| POST   | `/api/v1/transactions/withdraw`             | Takes simulated money out of your wallet                           |
| GET    | `/api/v1/transactions`                      | Lists your transactions                                            |
| GET    | `/api/v1/transactions/{id}`                 | Returns one of your transactions                                   |

Swagger UI documents every request, response and error.

### Authentication

Signing in returns a 15-minute access token in the response body and sets a refresh token as an HttpOnly cookie. Send the access token as `Authorization: Bearer <token>` and keep it in memory only. When it expires, call `/auth/refresh`.

```powershell
$api = 'http://localhost:3000/api/v1/auth'
$account = @{ email = 'asha@example.com'; password = 'correct horse battery'; fullName = 'Asha Verma' }
Invoke-RestMethod "$api/register" -Method Post -ContentType 'application/json' -Body ($account | ConvertTo-Json)

$credentials = @{ email = $account.email; password = $account.password }
$login = Invoke-RestMethod "$api/login" -Method Post -ContentType 'application/json' -Body ($credentials | ConvertTo-Json) -SessionVariable session
Invoke-RestMethod "$api/me" -Headers @{ Authorization = "Bearer $($login.accessToken)" }

$login = Invoke-RestMethod "$api/refresh" -Method Post -WebSession $session
```

- Each refresh token works once. Reusing an old one ends the session, because it may have been stolen.
- A session ends 7 days after sign-in. Refreshing does not extend it.
- If two requests refresh at the same moment, one succeeds and the other receives `409 REFRESH_TOKEN_ALREADY_USED`.

See [docs/authentication.md](docs/authentication.md) for the security design.

### Wallets

Registration creates an empty INR wallet. All wallet endpoints need an access token and return only the caller's own wallet. Continuing the example above:

```powershell
Invoke-RestMethod 'http://localhost:3000/api/v1/wallets/me/balance' -Headers @{ Authorization = "Bearer $($login.accessToken)" }
```

```json
{ "walletNumber": "DW004217783095", "currency": "INR", "balancePaise": "0" }
```

Amounts are whole paise in a decimal string, so `"150000"` is ₹1,500.00. See [docs/wallets.md](docs/wallets.md) for provisioning, the wallet lifecycle and recipient privacy.

### Simulated deposits

Deposits add pretend money. Each needs an `Idempotency-Key`, so a retry never adds the money twice:

```powershell
$headers = @{ Authorization = "Bearer $($login.accessToken)"; 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$body = @{ amountMinor = '50000' } | ConvertTo-Json
Invoke-RestMethod 'http://localhost:3000/api/v1/transactions/deposit' -Method Post -Headers $headers -ContentType 'application/json' -Body $body
Invoke-RestMethod 'http://localhost:3000/api/v1/transactions/deposit' -Method Post -Headers $headers -ContentType 'application/json' -Body $body
(Invoke-RestMethod 'http://localhost:3000/api/v1/transactions?limit=10' -Headers $headers).items
```

Both deposit calls return the same transaction, and the balance rises by ₹500.00 once. See [docs/ledger.md](docs/ledger.md) for the accounting rules, limits, locking and retry behaviour.

### Transfers and withdrawals

Transfers are addressed by wallet number. This example creates a second customer, sends them ₹200.00 and then withdraws ₹100.00:

```powershell
$transactions = 'http://localhost:3000/api/v1/transactions'
$friend = @{ email = 'ravi@example.com'; password = 'correct horse battery'; fullName = 'Ravi Rao' }
$null = Invoke-RestMethod "$api/register" -Method Post -ContentType 'application/json' -Body ($friend | ConvertTo-Json)
$friendLogin = Invoke-RestMethod "$api/login" -Method Post -ContentType 'application/json' -Body (@{ email = $friend.email; password = $friend.password } | ConvertTo-Json)
$friendWallet = Invoke-RestMethod 'http://localhost:3000/api/v1/wallets/me' -Headers @{ Authorization = "Bearer $($friendLogin.accessToken)" }

$headers['Idempotency-Key'] = [guid]::NewGuid().ToString()
$body = @{ recipientWalletIdentifier = $friendWallet.walletNumber; amountMinor = '20000'; description = 'Dinner' } | ConvertTo-Json
Invoke-RestMethod "$transactions/transfer" -Method Post -Headers $headers -ContentType 'application/json' -Body $body

$headers['Idempotency-Key'] = [guid]::NewGuid().ToString()
Invoke-RestMethod "$transactions/withdraw" -Method Post -Headers $headers -ContentType 'application/json' -Body '{"amountMinor":"10000"}'

(Invoke-RestMethod "${transactions}?direction=DEBIT" -Headers $headers).items
```

Both customers see the transfer in their history, each with the other's wallet number and abbreviated name. Withdrawals are simulated: nothing is sent to a bank.

Sign out with `Invoke-RestMethod "$api/logout" -Method Post -WebSession $session`. The access token stops working immediately.

### Health and errors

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
| `npm run admin:create`                         | Create an administrator                      |
| `npm run wallets:backfill`                     | Create missing wallets                       |
| `npm run format`                               | Format all files                             |

Integration tests start their own disposable PostgreSQL and Redis containers and never touch the development database.

GitHub Actions runs formatting, linting, type checks, tests and builds for pushes to `main` and for pull requests.
