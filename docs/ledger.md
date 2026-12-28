# Ledger and transactions

All money is simulated. Simulated deposits are available; transfers, withdrawals and reversals are not implemented yet.

## Double-entry accounting

Every posted transaction records the same amount twice: a debit to one account and a credit to another. Money can move but never appear or vanish, and total debits always equal total credits.

| Account               | Kind      | Increased by | Meaning                               |
| --------------------- | --------- | ------------ | ------------------------------------- |
| Customer wallet       | Liability | Credit       | Money the platform owes to a customer |
| `DEPOSIT_CLEARING`    | Asset     | Debit        | Simulated funds received from outside |
| `WITHDRAWAL_CLEARING` | Liability | Credit       | Reserved for simulated withdrawals    |

A ₹500 deposit:

| Account            | Debit   | Credit  |
| ------------------ | ------- | ------- |
| `DEPOSIT_CLEARING` | ₹500.00 |         |
| Customer wallet    |         | ₹500.00 |

System accounts are created by migrations. No endpoint returns, creates or changes them.

## How a deposit works

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API
    participant D as PostgreSQL
    C->>A: POST /transactions/deposit with Idempotency-Key
    A->>A: Authenticate and validate
    A->>D: BEGIN
    A->>D: Reserve the idempotency key
    alt The key already has a result
        D-->>A: Stored response
        A->>D: COMMIT
        A-->>C: 201 with the original response
    else The key is new
        A->>D: Lock the wallet
        A->>A: Check status and balance limit
        A->>D: Insert transaction, debit and credit
        A->>D: Update the wallet balance
        A->>D: Store the response with the key
        A->>D: COMMIT, which verifies that debits equal credits
        A-->>C: 201 Created
    end
```

## Atomicity and locking

- Everything above happens in one database transaction. An error at any step, including at commit, undoes all of it.
- `PostingService` is the only code that changes a balance. It refuses to run outside a transaction.
- Wallet rows are locked before their balance is read, so simultaneous requests take turns and none overwrites another's result.
- Locks are always taken in the same order: idempotency key first, then wallets by ascending ID. Operations that share wallets therefore wait for each other instead of deadlocking.
- Clearing accounts have no stored balance, so deposits by different customers do not wait for one another.

## Safeguards in the database

The database refuses the following even if the application is wrong:

- a posted transaction whose debits or credits differ from its amount
- entries on accounts that do not belong to the transaction's wallets
- any change to, or removal of, a ledger entry, ledger account or final transaction
- a negative balance or a second transaction with the same reference
- an idempotency key without a result

Nothing at this level compares `wallets.balance_paise` with the ledger. The posting service updates both together, and planned reconciliation will verify them.

## Amounts

| Limit                  | Value        | In paise     |
| ---------------------- | ------------ | ------------ |
| Smallest transaction   | ₹1           | `100`        |
| Largest transaction    | ₹1,00,000    | `10000000`   |
| Largest wallet balance | ₹1,00,00,000 | `1000000000` |

Requests send `amountMinor` as a string of whole paise, such as `"50000"` for ₹500.00. JSON numbers, decimals, signs, spaces, exponents and leading zeros are rejected. Calculations use `bigint`, and the limits keep every balance far below the `BIGINT` maximum.

## Idempotency

A client that loses the response to a request cannot know whether it succeeded. With an `Idempotency-Key`, it can simply send the request again.

| Situation                                      | Result                                                   |
| ---------------------------------------------- | -------------------------------------------------------- |
| First request succeeds                         | `201`, `Idempotent-Replayed: false`                      |
| Same key and amount again                      | The original `201` response, `Idempotent-Replayed: true` |
| Same key while the first request is running    | Waits for it, then returns the same response             |
| Same key with a different amount               | `409 IDEMPOTENCY_KEY_REUSED`                             |
| The request failed, with any 4xx or 5xx status | Nothing is saved, so the same key can be used again      |
| No response arrived                            | Retry with the same key                                  |

- Create a new key, such as a UUID, for each new deposit, and reuse it only for retries. Keys have 8 to 128 letters, digits or `. _ : -`.
- Keys belong to one user and one operation, so two users can use the same key.
- A replay returns the balance from right after the original deposit, not the current balance.
- A replay succeeds even if the wallet has been frozen since, because no money moves.
- Keys do not expire yet.

The key is reserved by inserting it under a unique constraint, not by first checking whether it exists. Two simultaneous requests can therefore never both proceed.

## Errors

| Status | Code                       | Meaning                                  |
| ------ | -------------------------- | ---------------------------------------- |
| 400    | `VALIDATION_FAILED`        | The amount or another field is invalid   |
| 400    | `IDEMPOTENCY_KEY_REQUIRED` | The header is missing                    |
| 400    | `IDEMPOTENCY_KEY_INVALID`  | The header has the wrong format          |
| 404    | `WALLET_NOT_FOUND`         | The user has no wallet                   |
| 409    | `WALLET_FROZEN`            | The wallet is frozen                     |
| 409    | `WALLET_CLOSED`            | The wallet is closed                     |
| 409    | `BALANCE_LIMIT_EXCEEDED`   | The balance would exceed the maximum     |
| 409    | `IDEMPOTENCY_KEY_REUSED`   | The key was used for a different request |

## History

`GET /api/v1/transactions` lists the caller's transactions, newest first. It accepts `type`, `status`, `limit` (1 to 100, default 20) and `cursor`. Pass the `nextCursor` of one page to get the next; it is `null` on the last page. New transactions do not shift later pages.

`GET /api/v1/transactions/{id}` returns one transaction. Someone else's transaction gives the same `404` as one that does not exist.
