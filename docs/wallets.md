# Wallets

Each customer has one INR wallet. A wallet starts empty and is filled with [simulated deposits and transfers](ledger.md).

## Structure

A wallet has two parts:

- A row in `wallets`, holding the public number, status and current balance.
- A customer account in `ledger_accounts`, to which debits and credits are posted.

The stored balance makes reads and spending checks fast. The ledger explains how the balance came about. Both must always agree.

## Provisioning

Registration writes the user, the role, the wallet and the ledger account in one database transaction. If any step fails, none of them is saved.

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API
    participant D as PostgreSQL
    C->>A: POST /auth/register
    A->>A: Validate and hash password
    A->>D: BEGIN
    A->>D: Insert user and USER role
    A->>D: Insert wallet with zero balance
    A->>D: Insert customer ledger account
    A->>D: COMMIT
    A-->>C: 201 Created
```

Provisioning can be repeated and run concurrently. Unique constraints, not a prior check, decide which attempt creates the wallet; the others return the existing one. Wallet numbers are random, and a number that is already taken is replaced with a new one.

Administrators do not get a wallet.

### Users without a wallet

Accounts registered before wallets existed are completed with:

```powershell
npm run wallets:backfill
```

The command creates only what is missing and never changes an existing wallet. Each user has their own transaction, so an interrupted run can simply be started again. It prints how many wallets it completed.

## Lifecycle

```mermaid
stateDiagram-v2
    [*] --> ACTIVE
    ACTIVE --> FROZEN
    FROZEN --> ACTIVE
    ACTIVE --> CLOSED
    CLOSED --> [*]
```

| Status   | Meaning                                                                        |
| -------- | ------------------------------------------------------------------------------ |
| `ACTIVE` | Fully usable                                                                   |
| `FROZEN` | Restricted by the platform. It can be viewed, but no money can enter or leave. |
| `CLOSED` | Permanently ended. It has a zero balance and cannot reopen.                    |

A frozen wallet must be unfrozen before it can be closed, so closing cannot bypass a restriction. The database enforces these rules and also refuses to change a wallet's owner, number or currency. No endpoint changes the status yet.

## Balances

Balances are whole paise: `BIGINT` in PostgreSQL, `bigint` in TypeScript and a decimal string in JSON, so `"150000"` is ₹1,500.00. Clients should use `BigInt` or a decimal library and never `parseFloat`.

Balances are read from PostgreSQL on every request and are not cached. No endpoint sets a balance; only the [posting service](ledger.md#atomicity-and-locking) changes one.

## Endpoints

All endpoints need an access token. The owner comes from the token, so there is no parameter with which to request someone else's wallet.

| Endpoint                                  | Returns                                        |
| ----------------------------------------- | ---------------------------------------------- |
| `GET /api/v1/wallets/me`                  | The whole wallet                               |
| `GET /api/v1/wallets/me/balance`          | Number, currency and balance                   |
| `GET /api/v1/wallets/me/status`           | Number and status                              |
| `GET /api/v1/wallets/recipients/{number}` | Number and abbreviated name, such as `Ravi R.` |

Recipient lookup needs the exact number and is limited to 20 requests per user per minute. Unknown numbers, closed wallets and suspended owners give the same `RECIPIENT_NOT_FOUND` answer. The response never includes a balance, email address, status or internal ID.
