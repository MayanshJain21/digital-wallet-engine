import { BadRequestException, Injectable } from '@nestjs/common';
import { Brackets, DataSource, type SelectQueryBuilder } from 'typeorm';
import { CURRENCY } from '../common/currency';
import { IdempotentOperation } from '../idempotency/entities/idempotency-key.entity';
import { IdempotencyService, type IdempotentResult } from '../idempotency/idempotency.service';
import { SystemAccountCode } from '../ledger/entities/ledger-account.entity';
import { WalletsService } from '../wallets/wallets.service';
import type { ListTransactionsQuery } from './dto/list-transactions.query';
import {
  type DepositResponse,
  type TransactionPage,
  TransactionResponse,
} from './dto/transaction-responses.dto';
import { Transaction, TransactionStatus, TransactionType } from './entities/transaction.entity';
import { PostingService } from './posting.service';
import { TransactionNotFoundException } from './transaction.exceptions';

@Injectable()
export class TransactionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly wallets: WalletsService,
    private readonly idempotency: IdempotencyService,
    private readonly posting: PostingService,
  ) {}

  /** Adds simulated money to the user's own wallet, at most once per idempotency key. */
  async deposit(
    userId: string,
    amountPaise: bigint,
    idempotencyKey: string,
  ): Promise<IdempotentResult<DepositResponse>> {
    return this.idempotency.execute(
      {
        userId,
        operation: IdempotentOperation.Deposit,
        key: idempotencyKey,
        parameters: { amountPaise: amountPaise.toString(), currency: CURRENCY },
      },
      async (manager) => {
        const { id: walletId } = await this.wallets.getByOwner(userId, manager);
        const { transaction, balances } = await this.posting.post(manager, {
          type: TransactionType.Deposit,
          initiatedByUserId: userId,
          amountPaise,
          from: { system: SystemAccountCode.DepositClearing },
          to: { walletId },
          description: 'Simulated deposit',
        });

        return {
          transactionId: transaction.id,
          response: {
            ...TransactionResponse.from(transaction, walletId),
            resultingBalanceMinor: String(balances.get(walletId)),
          },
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
      items: items.map((transaction) => TransactionResponse.from(transaction, walletId)),
      nextCursor: rows.length > query.limit ? (items.at(-1)?.id ?? null) : null,
    };
  }

  async get(userId: string, transactionId: string): Promise<TransactionResponse> {
    const { id: walletId } = await this.wallets.getByOwner(userId);
    const transaction = await this.visibleTo(userId, walletId)
      .andWhere('t.id = :transactionId', { transactionId })
      .getOne();
    if (!transaction) throw new TransactionNotFoundException();
    return TransactionResponse.from(transaction, walletId);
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
