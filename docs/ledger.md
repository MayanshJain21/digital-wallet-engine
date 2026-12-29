# Ledger and transactions

All money is simulated. Customers can deposit, transfer and withdraw; reversals are not implemented yet.

## Double-entry accounting

Every posted transaction records the same amount twice: a debit to one account and a credit to another. Money can move but never appear or vanish, and total debits always equal total credits.

| Account               | Kind      | Increased by | Meaning                               |
| --------------------- | --------- | ------------ | ------------------------------------- |
| Customer wallet       | Liability | Credit       | Money the platform owes to a customer |
| `DEPOSIT_CLEARING`    | Asset     | Debit        | Simulated funds received from outside |
| `WITHDRAWAL_CLEARING` | Liability | Credit       | Simulated funds sent outside          |

| Operation  | Debit              | Credit                | Effect on the total held by customers |
| ---------- | ------------------ | --------------------- | ------------------------------------- |
| Deposit    | `DEPOSIT_CLEARING` | Customer wallet       | Rises                                 |
| Transfer   | Sender's wallet    | Recipient's wallet    | Unchanged                             |
| Withdrawal | Customer wallet    | `WITHDRAWAL_CLEARING` | Falls                                 |

System accounts are created by migrations. No endpoint returns, creates or changes them.

## How money moves

Deposits, transfers and withdrawals follow one path. Each operation only decides which accounts to debit and credit; `PostingService` does the rest.

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API
    participant D as PostgreSQL
    C->>A: POST deposit, transfer or withdraw with Idempotency-Key
    A->>A: Authenticate and validate
    A->>D: BEGIN
    A->>D: Reserve the idempotency key
    alt The key already has a result
        D-->>A: Stored response
        A->>D: COMMIT
        A-->>C: 201 with the original response
    else The key is new
        A->>D: Find the caller's wallet and, for a transfer, the recipient's
        A->>D: Lock the wallets in ascending ID order
        A->>A: Check statuses, funds and balance limit on the locked rows
        A->>D: Insert transaction, debit and credit
        A->>D: Update the balance of each wallet
        A->>D: Store the response with the key
        A->>D: COMMIT, which verifies that debits equal credits
        A-->>C: 201 Created
    end
```

Wallet statuses and balances are always checked on the locked rows, whatever was read earlier. Redis and cached values are never consulted.

### Transfers

- `recipientWalletIdentifier` is the recipient's public wallet number, such as `DW004217783095`. Internal IDs are not accepted.
- An optional `description` of up to 140 characters is visible to both customers.
- The response shows the sender's new balance only.
- Unknown numbers, closed wallets and suspended owners all give `RECIPIENT_NOT_FOUND`, as recipient lookup does. A frozen wallet and one that would exceed its balance limit both give `RECIPIENT_UNAVAILABLE`, so the sender is not told about the recipient's status or balance.

### Withdrawals

A withdrawal reduces the balance and records the amount in `WITHDRAWAL_CLEARING`. It is a simulation: there are no bank details and nothing is paid out. The whole balance can be withdrawn.

## Atomicity and locking

- Everything above happens in one database transaction. An error at any step, including at commit, undoes all of it.
- `PostingService` is the only code that changes a balance. It refuses to run outside a transaction.
- Wallet rows are locked before their balance is read, so simultaneous requests take turns and none overwrites another's result. Two requests cannot both spend the same money.
- Locks are always taken in the same order: idempotency key first, then wallets by ascending ID. When two customers pay each other at the same moment, both transfers therefore lock the same wallet first, and one waits instead of deadlocking.
- Clearing accounts have no stored balance, so deposits and withdrawals by different customers do not wait for one another.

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

| Situation                                           | Result                                                   |
| --------------------------------------------------- | -------------------------------------------------------- |
| First request succeeds                              | `201`, `Idempotent-Replayed: false`                      |
| Same key and request again                          | The original `201` response, `Idempotent-Replayed: true` |
| Same key while the first request is running         | Waits for it, then returns the same response             |
| Same key with a different amount, recipient or note | `409 IDEMPOTENCY_KEY_REUSED`                             |
| The request failed with a 4xx or 500 status         | Nothing is saved, so the same key can be used again      |
| No response arrived, or the status is 503           | Retry with the same key                                  |

- Create a new key, such as a UUID, for each new operation, and reuse it only for retries. Keys have 8 to 128 letters, digits or `. _ : -`.
- Keys belong to one user and one operation, so two users can use the same key, and so can a deposit and a transfer.
- A replay returns the balance from right after the original transaction, not the current balance.
- A replay succeeds even if a wallet has been frozen or closed since, because no money moves.
- Keys do not expire yet.

The key is reserved by inserting it under a unique constraint, not by first checking whether it exists. Two simultaneous requests can therefore never both proceed.

## Errors

| Status | Code                       | Meaning                                    |
| ------ | -------------------------- | ------------------------------------------ |
| 400    | `VALIDATION_FAILED`        | The amount or another field is invalid     |
| 400    | `IDEMPOTENCY_KEY_REQUIRED` | The header is missing                      |
| 400    | `IDEMPOTENCY_KEY_INVALID`  | The header has the wrong format            |
| 400    | `SELF_TRANSFER`            | The recipient is the sender                |
| 404    | `WALLET_NOT_FOUND`         | The user has no wallet                     |
| 404    | `RECIPIENT_NOT_FOUND`      | No payable wallet has this number          |
| 409    | `INSUFFICIENT_FUNDS`       | The caller's balance is too low            |
| 409    | `WALLET_FROZEN`            | The caller's wallet is frozen              |
| 409    | `WALLET_CLOSED`            | The caller's wallet is closed              |
| 409    | `BALANCE_LIMIT_EXCEEDED`   | A deposit would exceed the maximum balance |
| 409    | `RECIPIENT_UNAVAILABLE`    | The recipient cannot receive this transfer |
| 409    | `IDEMPOTENCY_KEY_REUSED`   | The key was used for a different request   |
| 503    | `TEMPORARILY_UNAVAILABLE`  | The database is briefly unavailable        |

After a `503`, send the same request with the same key. If the connection was lost while committing, the operation may already have succeeded, and the key ensures that it is not repeated.

## History

`GET /api/v1/transactions` lists the caller's transactions, newest first. It accepts `type`, `status`, `direction`, `limit` (1 to 100, default 20) and `cursor`. Pass the `nextCursor` of one page to get the next; it is `null` on the last page. New transactions do not shift later pages.

`direction` describes the effect on the caller's wallet: `CREDIT` for money coming in, `DEBIT` for money going out. A transfer therefore appears as a `DEBIT` to the sender and a `CREDIT` to the recipient.

`counterparty` names the other customer in a transfer by wallet number and abbreviated name, such as `Ravi R.`. It never includes their email address, status, balance or internal IDs.

`GET /api/v1/transactions/{id}` returns one transaction. Someone else's transaction gives the same `404` as one that does not exist.
