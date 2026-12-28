# Database schema

PostgreSQL 18 is the single source of financial truth. The schema is created only by versioned migrations in `backend/src/database/migrations`; automatic synchronization is disabled. The schema is in place, and registration creates wallets and ledger accounts. [ledger.md](../ledger.md) describes how transactions are posted.

## Entity relationships

```mermaid
erDiagram
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : "granted through"
    users ||--o| wallets : owns
    users ||--o{ auth_sessions : "signs in with"
    auth_sessions ||--o{ refresh_tokens : issues
    users ||--o{ transactions : initiates
    wallets ||--o| ledger_accounts : "recorded in"
    wallets |o--o{ transactions : "source of"
    wallets |o--o{ transactions : "destination of"
    transactions |o--o{ transactions : reverses
    transactions ||--o{ ledger_entries : "posted as"
    ledger_accounts ||--o{ ledger_entries : contains
    users ||--o{ idempotency_keys : sends
    transactions ||--o| idempotency_keys : "result of"

    users {
        uuid id PK
        varchar email UK
        varchar password_hash
        varchar full_name
        varchar status
        timestamptz created_at
        timestamptz updated_at
    }
    roles {
        uuid id PK
        varchar name UK
        timestamptz created_at
    }
    user_roles {
        uuid user_id PK, FK
        uuid role_id PK, FK
        timestamptz created_at
    }
    auth_sessions {
        uuid id PK
        uuid user_id FK
        timestamptz expires_at
        timestamptz revoked_at
        varchar revocation_reason
        timestamptz created_at
    }
    refresh_tokens {
        uuid id PK
        uuid session_id FK
        varchar token_hash UK
        timestamptz used_at
        timestamptz created_at
    }
    wallets {
        uuid id PK
        uuid user_id FK, UK
        varchar wallet_number UK
        varchar currency
        bigint balance_paise
        varchar status
        timestamptz created_at
        timestamptz updated_at
    }
    ledger_accounts {
        uuid id PK
        varchar type
        uuid wallet_id FK, UK
        varchar system_code UK
        varchar normal_balance
        varchar currency
        timestamptz created_at
    }
    transactions {
        uuid id PK
        varchar reference UK
        varchar type
        varchar status
        uuid source_wallet_id FK
        uuid destination_wallet_id FK
        uuid initiated_by_user_id FK
        bigint amount_paise
        varchar currency
        varchar description
        varchar failure_code
        uuid reverses_transaction_id FK
        timestamptz posted_at
        timestamptz created_at
        timestamptz updated_at
    }
    idempotency_keys {
        uuid id PK
        uuid user_id FK
        varchar operation
        varchar key
        varchar request_fingerprint
        uuid transaction_id FK, UK
        json response
        timestamptz created_at
    }
    ledger_entries {
        uuid id PK
        bigint entry_number UK
        uuid transaction_id FK
        uuid ledger_account_id FK
        varchar direction
        bigint amount_paise
        timestamptz created_at
    }
```

## Tables

| Table              | Purpose                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------- |
| `users`            | People who can sign in. Emails are stored trimmed and in lower case.                                        |
| `roles`            | Reference data: `USER` and `ADMIN`, created by the migration.                                               |
| `user_roles`       | Roles granted to each user.                                                                                 |
| `auth_sessions`    | One sign-in on one device, with its expiry and revocation.                                                  |
| `refresh_tokens`   | Hashes of issued refresh tokens. Used ones are kept to detect reuse.                                        |
| `wallets`          | One INR wallet per user, with its current balance and status (`ACTIVE`, `FROZEN`, `CLOSED`).                |
| `ledger_accounts`  | One `CUSTOMER` account per wallet, plus the `SYSTEM` accounts `DEPOSIT_CLEARING` and `WITHDRAWAL_CLEARING`. |
| `transactions`     | Every financial request and its outcome, including those that did not move money.                           |
| `ledger_entries`   | The debit and credit lines of posted transactions.                                                          |
| `idempotency_keys` | One row per completed financial request, with its fingerprint and response, for safe retries.               |

## Monetary precision

- Amounts are whole paise in `BIGINT` columns. ₹1.00 is `100`.
- TypeScript code uses `bigint`. The driver returns `BIGINT` as a string, which a column transformer converts, so values never pass through a floating-point number.
- API amounts are decimal strings, because JSON numbers lose precision above 2^53 in JavaScript clients.
- One transaction must be between 1 paisa and ₹100 crore (100,000,000,000 paise). This is a safety ceiling; business limits are configured separately.

## Accounting conventions

Customer balances are money the platform owes to customers, so customer accounts are liabilities.

| Account               | Normal balance | Balance formula  | Meaning                                         |
| --------------------- | -------------- | ---------------- | ----------------------------------------------- |
| Customer              | Credit         | Credits − debits | Money owed to the customer                      |
| `DEPOSIT_CLEARING`    | Debit          | Debits − credits | Simulated money received from outside           |
| `WITHDRAWAL_CLEARING` | Credit         | Credits − debits | Simulated money sent out, or due to be sent out |

| Operation  | Debit                 | Credit                |
| ---------- | --------------------- | --------------------- |
| Deposit    | `DEPOSIT_CLEARING`    | Customer              |
| Withdrawal | Customer              | `WITHDRAWAL_CLEARING` |
| Transfer   | Sender                | Receiver              |
| Reversal   | The original's credit | The original's debit  |

A reversal is a new transaction with opposite entries that references the original. The original never changes.

Clearing balances are calculated from entries, not stored. Storing them would make every deposit compete for the same row.

## Integrity rules

Rules live in the database, so an application bug cannot break them.

| Rule                                                                                  | Enforced by                                                        |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Customer balances are never negative                                                  | `chk_wallets_balance_non_negative`                                 |
| A closed wallet is empty                                                              | `chk_wallets_closed_is_empty`                                      |
| A new wallet is active with a zero balance                                            | `trg_wallets_guard_insert`                                         |
| A wallet's owner, number and currency never change, and a closed wallet never changes | `trg_wallets_guard_update`                                         |
| A frozen wallet must be unfrozen before it is closed                                  | `trg_wallets_guard_update`                                         |
| A user has one wallet, and a wallet has one ledger account                            | `uq_wallets_user_id`, `uq_ledger_accounts_wallet_id`               |
| Only INR is accepted                                                                  | `currency` check on wallets, accounts and transactions             |
| Wallets fit the transaction type, and self-transfers are impossible                   | `chk_transactions_wallets`                                         |
| A posted transaction has debits and credits that each equal its amount                | Deferred triggers on `transactions` and `ledger_entries`           |
| A transaction that is not posted has no entries                                       | The same deferred triggers                                         |
| Entries cannot be updated, deleted or truncated                                       | `trg_ledger_entries_immutable`, `trg_ledger_entries_no_truncate`   |
| Ledger accounts cannot be changed or deleted                                          | `trg_ledger_accounts_immutable`, `trg_ledger_accounts_no_truncate` |
| Entries are posted to the accounts of the transaction's own wallets                   | The same deferred triggers                                         |
| A transaction reference is unique and permanent                                       | `uq_transactions_reference`, `trg_transactions_guard_update`       |
| A user can use an idempotency key once per operation                                  | `uq_idempotency_keys_user_operation_key`                           |
| An idempotency key is never saved without its result                                  | `trg_idempotency_keys_complete`                                    |
| Transactions cannot be deleted, and only a pending one can be settled                 | `trg_transactions_no_delete`, `trg_transactions_guard_update`      |
| A transaction is reversed at most once, but a failed reversal can be retried          | `uq_transactions_posted_reversal`                                  |

The balance triggers run at commit, because a transaction and its entries are written by several statements. If they do not balance, the whole database transaction rolls back.

These rules do not check that `wallets.balance_paise` matches the ledger. The posting service is responsible for that, and reconciliation is planned to verify it. A database owner can also disable triggers, so production deployments should run the API with a role that does not own the tables.

## Transaction status

| Status           | Moves money | Can change                           |
| ---------------- | ----------- | ------------------------------------ |
| `PENDING_REVIEW` | No          | Yes, to any other status             |
| `POSTED`         | Yes         | No                                   |
| `FAILED`         | No          | No. `failure_code` gives the reason. |
| `BLOCKED`        | No          | No. `failure_code` gives the reason. |
| `REJECTED`       | No          | No                                   |

See [wallets.md](../wallets.md) for the wallet lifecycle.

## Keys and timestamps

- Primary keys use UUID version 7. They are time-ordered, so new rows append to the index instead of scattering across it. They do reveal roughly when a row was created.
- `ledger_entries.entry_number` gives entries a fixed order within an account. Gaps are normal, because rolled-back transactions use up numbers.
- Timestamps use `timestamptz`, which stores UTC instants.

## Indexes

Primary keys and unique constraints create their own indexes. The others are:

| Index                                     | Supports                                               |
| ----------------------------------------- | ------------------------------------------------------ |
| `idx_transactions_source_wallet`          | A wallet's outgoing history, newest first, with paging |
| `idx_transactions_destination_wallet`     | A wallet's incoming history, newest first, with paging |
| `idx_transactions_initiated_by`           | Transactions started by a user                         |
| `idx_transactions_pending_review`         | The review queue. Partial, so it stays small.          |
| `idx_ledger_entries_account_entry_number` | Statements and balance calculation for one account     |
| `idx_user_roles_role_id`                  | Finding the users who hold a role                      |
| `idx_auth_sessions_user_id`               | Finding a user's sessions                              |
| `idx_refresh_tokens_session_id`           | Finding a session's tokens                             |

Entries of one transaction are found through `uq_ledger_entries_transaction_account`, which also limits each account to one entry per transaction.

## Changing the schema

1. Update the entity.
2. Run `npm run migration:generate --workspace backend -- src/database/migrations/DescribeTheChange`.
3. Review the SQL, and write triggers and functions by hand, because TypeORM does not track them.
4. Add the migration to `backend/src/database/database.options.ts`.
5. Run the integration tests. They apply, roll back and reapply every migration, and fail if entities and migrations differ.
