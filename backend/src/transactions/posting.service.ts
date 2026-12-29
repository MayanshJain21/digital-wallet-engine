import { Injectable } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import { type LedgerParty, LedgerService } from '../ledger/ledger.service';
import { Wallet, WalletStatus } from '../wallets/entities/wallet.entity';
import {
  Transaction,
  TransactionStatus,
  type TransactionType,
} from './entities/transaction.entity';
import { MAX_WALLET_BALANCE_PAISE } from './transaction-limits';
import { generateTransactionReference } from './transaction-reference';
import {
  BalanceLimitExceededException,
  InsufficientFundsException,
  RecipientUnavailableException,
  WalletNotActiveException,
} from './transaction.exceptions';

export interface PostingRequest {
  type: TransactionType;
  initiatedByUserId: string;
  amountPaise: bigint;
  /** Where the money comes from. This account is debited. */
  from: LedgerParty;
  /** Where the money goes. This account is credited. */
  to: LedgerParty;
  description: string | null;
}

export interface PostedTransaction {
  transaction: Transaction;
  /** New balances of the wallets involved, by wallet ID. */
  balances: ReadonlyMap<string, bigint>;
}

/** The only code that changes a wallet balance. */
@Injectable()
export class PostingService {
  constructor(private readonly ledger: LedgerService) {}

  /**
   * Moves money between two parties: locks the wallets, checks them, then writes the transaction,
   * its ledger entries and the new balances. The caller supplies the database transaction and must
   * let it roll back if this throws.
   */
  async post(manager: EntityManager, request: PostingRequest): Promise<PostedTransaction> {
    if (!manager.queryRunner?.isTransactionActive) {
      throw new Error('Posting requires an active database transaction');
    }

    const { amountPaise } = request;
    const sourceWalletId = walletIdOf(request.from);
    const destinationWalletId = walletIdOf(request.to);
    const wallets = await this.lockWallets(manager, [sourceWalletId, destinationWalletId]);

    const source = wallets.find((wallet) => wallet.id === sourceWalletId);
    const destination = wallets.find((wallet) => wallet.id === destinationWalletId);

    // The payer is checked first, so the error does not depend on the order of the wallet IDs.
    const balances = new Map<string, bigint>();
    if (source) balances.set(source.id, balanceAfterDebit(source, amountPaise));
    if (destination) {
      const paidByAnotherCustomer = source !== undefined;
      balances.set(
        destination.id,
        balanceAfterCredit(destination, amountPaise, paidByAnotherCustomer),
      );
    }

    const transaction = await manager.save(Transaction, {
      reference: generateTransactionReference(),
      type: request.type,
      status: TransactionStatus.Posted,
      sourceWalletId,
      destinationWalletId,
      initiatedByUserId: request.initiatedByUserId,
      amountPaise,
      description: request.description,
      postedAt: new Date(),
    });
    await this.ledger.record(manager, {
      transactionId: transaction.id,
      amountPaise,
      debit: request.from,
      credit: request.to,
    });
    for (const [walletId, balancePaise] of balances) {
      await manager.update(Wallet, walletId, { balancePaise });
    }

    return { transaction, balances };
  }

  /**
   * Locks in ascending ID order. Two postings that share wallets therefore wait for each other
   * instead of deadlocking, and each reads the balance the previous one committed.
   */
  private async lockWallets(manager: EntityManager, ids: (string | null)[]): Promise<Wallet[]> {
    const walletIds = ids.filter((id) => id !== null);
    if (new Set(walletIds).size !== walletIds.length) {
      throw new Error('A posting needs two different parties');
    }

    const wallets = await manager.find(Wallet, {
      where: { id: In(walletIds) },
      order: { id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
    if (wallets.length !== walletIds.length) throw new Error('A wallet in the posting is missing');
    return wallets;
  }
}

function balanceAfterDebit(wallet: Wallet, amountPaise: bigint): bigint {
  if (wallet.status !== WalletStatus.Active) throw new WalletNotActiveException(wallet.status);
  const balance = wallet.balancePaise - amountPaise;
  if (balance < 0n) throw new InsufficientFundsException();
  return balance;
}

function balanceAfterCredit(
  wallet: Wallet,
  amountPaise: bigint,
  paidByAnotherCustomer: boolean,
): bigint {
  const balance = wallet.balancePaise + amountPaise;
  const isActive = wallet.status === WalletStatus.Active;
  const exceedsLimit = balance > MAX_WALLET_BALANCE_PAISE;

  if (paidByAnotherCustomer && (!isActive || exceedsLimit)) {
    throw new RecipientUnavailableException();
  }
  if (!isActive) throw new WalletNotActiveException(wallet.status);
  if (exceedsLimit) throw new BalanceLimitExceededException();
  return balance;
}

function walletIdOf(party: LedgerParty): string | null {
  return 'walletId' in party ? party.walletId : null;
}
