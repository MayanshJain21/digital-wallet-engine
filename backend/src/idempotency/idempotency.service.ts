import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { IdempotencyKey, type IdempotentOperation } from './entities/idempotency-key.entity';
import { fingerprintRequest } from './request-fingerprint';

export interface IdempotentRequest {
  userId: string;
  operation: IdempotentOperation;
  key: string;
  /** Everything that determines the outcome, in canonical form. */
  parameters: Readonly<Record<string, string>>;
}

export interface IdempotentResult<T> {
  response: T;
  replayed: boolean;
}

@Injectable()
export class IdempotencyService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Runs `work` in a database transaction at most once per key and returns the stored response for
   * every repeat.
   *
   * The key is reserved by inserting it first. A concurrent duplicate waits on the unique
   * constraint until this transaction ends: after a commit it finds the stored response, and after
   * a rollback it takes over the reservation. Failures therefore never use up a key.
   */
  async execute<T extends object>(
    request: IdempotentRequest,
    work: (manager: EntityManager) => Promise<{ transactionId: string; response: T }>,
  ): Promise<IdempotentResult<T>> {
    const { userId, operation, key } = request;
    const requestFingerprint = fingerprintRequest(request.parameters);

    return this.dataSource.transaction(async (manager) => {
      const reservation = await manager
        .createQueryBuilder()
        .insert()
        .into(IdempotencyKey)
        .values({ userId, operation, key, requestFingerprint })
        .orIgnore()
        .returning('id')
        .execute();
      const [reserved] = reservation.raw as { id: string }[];

      if (!reserved) {
        const original = await manager.findOneByOrFail(IdempotencyKey, { userId, operation, key });
        if (original.requestFingerprint !== requestFingerprint) {
          throw new ConflictException({
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'This Idempotency-Key was already used for a different request',
          });
        }
        return { response: original.response as T, replayed: true };
      }

      const { transactionId, response } = await work(manager);
      await manager.update(IdempotencyKey, reserved.id, { transactionId, response });
      return { response, replayed: false };
    });
  }
}
