import { BadRequestException, Injectable } from '@nestjs/common';
import { Brackets, DataSource, type EntityManager, type SelectQueryBuilder } from 'typeorm';
import { CURRENCY } from '../common/currency';
import { IdempotentOperation } from '../idempotency/entities/idempotency-key.entity';
import { IdempotencyService, type IdempotentResult } from '../idempotency/idempotency.service';
import { EntryDirection } from '../ledger/entities/entry-direction';
import { SystemAccountCode } from '../ledger/entities/ledger-account.entity';
import type { Wallet } from '../wallets/entities/wallet.entity';
import { type WalletHolder, WalletsService } from '../wallets/wallets.service';
import type { ListTransactionsQuery } from './dto/list-transactions.query';
import {
  type PostedTransactionResponse,
  type TransactionPage,
  TransactionResponse,
} from './dto/transaction-responses.dto';
import { Transaction, TransactionStatus, TransactionType } from './entities/transaction.entity';
import { type PostingRequest, PostingService } from './posting.service';
import { SelfTransferException, TransactionNotFoundException } from './transaction.exceptions';

export interface TransferDetails {
  recipientWalletNumber: string;
  amountPaise: bigint;
  description: string | null;
}

interface OperationRequest {
  userId: string;
  operation: IdempotentOperation;
  idempotencyKey: string;
  amountPaise: bigint;
  /** What else identifies the request, besides its amount and currency. */
  parameters?: Readonly<Record<string, string>>;
}

/** What an operation decides for itself. Everything else is the same for all of them. */
interface OperationPlan extends Pick<PostingRequest, 'type' | 'from' | 'to' | 'description'> {
  counterparty: WalletHolder | null;
}

@Injectable()
export class TransactionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly wallets: WalletsService,
    private readonly idempotency: IdempotencyService,
    private readonly posting: PostingService,
  ) {}

  /** Adds simulated money to the user's own wallet. */
  deposit(
    userId: string,
    amountPaise: bigint,
    idempotencyKey: string,
  ): Promise<IdempotentResult<PostedTransactionResponse>> {
    return this.postOnce(
      { userId, operation: IdempotentOperation.Deposit, idempotencyKey, amountPaise },
      (wallet) => ({
        type: TransactionType.Deposit,
        from: { system: SystemAccountCode.DepositClearing },
        to: { walletId: wallet.id },
        description: 'Simulated deposit',
        counterparty: null,
      }),
    );
  }

  /** Takes simulated money out of the user's own wallet. Nothing is sent to a bank. */
  withdraw(
    userId: string,
    amountPaise: bigint,
    idempotencyKey: string,
  ): Promise<IdempotentResult<PostedTransactionResponse>> {
    return this.postOnce(
      { userId, operation: IdempotentOperation.Withdrawal, idempotencyKey, amountPaise },
      (wallet) => ({
        type: TransactionType.Withdrawal,
        from: { walletId: wallet.id },
        to: { system: SystemAccountCode.WithdrawalClearing },
        description: 'Simulated withdrawal',
        counterparty: null,
      }),
    );
  }

  /** Moves simulated money from the user's own wallet to another customer's. */
  transfer(
    userId: string,
    { recipientWalletNumber, amountPaise, description }: TransferDetails,
    idempotencyKey: string,
  ): Promise<IdempotentResult<PostedTransactionResponse>> {
    return this.postOnce(
      {
        userId,
        operation: IdempotentOperation.Transfer,
        idempotencyKey,
        amountPaise,
        parameters: { recipientWalletNumber, description: description ?? '' },
      },
      async (wallet, manager) => {
        if (wallet.walletNumber === recipientWalletNumber) throw new SelfTransferException();
        const recipient = await this.wallets.findRecipient(recipientWalletNumber, manager);
        return {
          type: TransactionType.Transfer,
          from: { walletId: wallet.id },
          to: { walletId: recipient.walletId },
          description,
          counterparty: recipient,
        };
      },
    );
  }

  /** Newest first. The cursor marks a row, not a position, so new transactions never shift pages. */
  async list(userId: string, query: ListTransactionsQuery): Promise<TransactionPage> {
    const { id: walletId } = await this.wallets.getByOwner(userId);
    const builder = this.visibleTo(userId, walletId)
      .orderBy('t.createdAt', 'DESC')
      .addOrderBy('t.id', 'DESC')
      .take(query.limit + 1);

    if (query.type) builder.andWhere('t.type = :type', { type: query.type });
    if (query.status) builder.andWhere('t.status = :status', { status: query.status });
    if (query.direction === EntryDirection.Credit) {
      builder.andWhere('t.destinationWalletId = :walletId');
    } else if (query.direction === EntryDirection.Debit) {
      builder.andWhere('t.sourceWalletId = :walletId');
    }
    if (query.cursor) {
      const known = await this.visibleTo(userId, walletId)
        .andWhere('t.id = :cursor', { cursor: query.cursor })
        .getExists();
      if (!known) {
        throw new BadRequestException({ code: 'INVALID_CURSOR', message: 'Unknown cursor' });
      }
      // Compared inside PostgreSQL, because a JavaScript date would lose the microseconds.
      builder.andWhere(
        '(t.created_at, t.id) < (SELECT c.created_at, c.id FROM transactions c WHERE c.id = :cursor)',
        { cursor: query.cursor },
      );
    }

    const rows = await builder.getMany();
    const items = rows.slice(0, query.limit);
    return {
      items: await this.describe(items, walletId),
      nextCursor: rows.length > query.limit ? (items.at(-1)?.id ?? null) : null,
    };
  }

  async get(userId: string, transactionId: string): Promise<TransactionResponse> {
    const { id: walletId } = await this.wallets.getByOwner(userId);
    const transactions = await this.visibleTo(userId, walletId)
      .andWhere('t.id = :transactionId', { transactionId })
      .getMany();
    const [transaction] = await this.describe(transactions, walletId);
    if (!transaction) throw new TransactionNotFoundException();
    return transaction;
  }

  /**
   * The path shared by every operation. It reserves the idempotency key, plans and posts the
   * movement, and stores the response, all in one database transaction. `plan` may read through
   * the manager it receives, but the posting service checks everything again under lock.
   */
  private postOnce(
    request: OperationRequest,
    plan: (wallet: Wallet, manager: EntityManager) => OperationPlan | Promise<OperationPlan>,
  ): Promise<IdempotentResult<PostedTransactionResponse>> {
    const { userId, operation, idempotencyKey, amountPaise } = request;
    const parameters = {
      ...request.parameters,
      amountPaise: amountPaise.toString(),
      currency: CURRENCY,
    };

    return this.idempotency.execute(
      { userId, operation, key: idempotencyKey, parameters },
      async (manager) => {
        const wallet = await this.wallets.getByOwner(userId, manager);
        const { counterparty, ...movement } = await plan(wallet, manager);
        const { transaction, balances } = await this.posting.post(manager, {
          ...movement,
          initiatedByUserId: userId,
          amountPaise,
        });

        return {
          transactionId: transaction.id,
          response: {
            ...TransactionResponse.from(transaction, wallet.id, counterparty),
            resultingBalanceMinor: String(balances.get(wallet.id)),
          },
        };
      },
    );
  }

  private async describe(
    transactions: Transaction[],
    walletId: string,
  ): Promise<TransactionResponse[]> {
    const otherWalletId = (transaction: Transaction) =>
      transaction.destinationWalletId === walletId
        ? transaction.sourceWalletId
        : transaction.destinationWalletId;
    const others = new Set(transactions.map(otherWalletId).filter((id) => id !== null));
    const holders = await this.wallets.findHolders([...others]);

    return transactions.map((transaction) =>
      TransactionResponse.from(
        transaction,
        walletId,
        holders.get(otherWalletId(transaction) ?? '') ?? null,
      ),
    );
  }

  /** Owners see everything they started, and money from others only once it has arrived. */
  private visibleTo(userId: string, walletId: string): SelectQueryBuilder<Transaction> {
    return this.dataSource
      .getRepository(Transaction)
      .createQueryBuilder('t')
      .where(
        new Brackets((owned) =>
          owned
            .where('t.sourceWalletId = :walletId')
            .orWhere(
              't.destinationWalletId = :walletId AND (t.status = :posted OR t.initiatedByUserId = :userId)',
            ),
        ),
        { walletId, userId, posted: TransactionStatus.Posted },
      );
  }
}
