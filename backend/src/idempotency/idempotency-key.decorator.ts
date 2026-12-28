import {
  applyDecorators,
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import type { Request } from 'express';

export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';
export const REPLAYED_HEADER = 'Idempotent-Replayed';

const VALID_KEY = /^[A-Za-z0-9._:-]{8,128}$/;

/** Reads and validates the required Idempotency-Key header. */
export const IdempotencyKeyHeader = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const key = context.switchToHttp().getRequest<Request>().header(IDEMPOTENCY_KEY_HEADER);

    if (!key) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: `The ${IDEMPOTENCY_KEY_HEADER} header is required`,
      });
    }
    if (!VALID_KEY.test(key)) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_INVALID',
        message: `${IDEMPOTENCY_KEY_HEADER} must be 8 to 128 letters, digits or . _ : -`,
      });
    }
    return key;
  },
);

export const ApiIdempotencyKey = () =>
  applyDecorators(
    ApiHeader({
      name: IDEMPOTENCY_KEY_HEADER,
      required: true,
      schema: { type: 'string', pattern: VALID_KEY.source },
      example: '3f1c9a52-7d0e-4c1b-9a43-0d5f6f1b2c77',
      description:
        'A unique value for this operation, such as a UUID. Reuse it only to retry the same request.',
    }),
  );
