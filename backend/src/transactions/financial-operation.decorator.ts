import { applyDecorators, Header, HttpStatus } from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation } from '@nestjs/swagger';
import { ApiErrors } from '../common/filters/api-errors.decorator';
import { ApiIdempotencyKey, REPLAYED_HEADER } from '../idempotency/idempotency-key.decorator';
import { PostedTransactionResponse } from './dto/transaction-responses.dto';

/** The headers and documentation shared by every endpoint that moves money. */
export function FinancialOperation(options: { summary: string; description: string }) {
  return applyDecorators(
    Header('Cache-Control', 'no-store'),
    ApiIdempotencyKey(),
    ApiOperation({
      summary: options.summary,
      description: `${options.description} Repeating a request with the same key returns the original response with "${REPLAYED_HEADER}: true" and does not move money again. A failed request does not use up its key.`,
    }),
    ApiCreatedResponse({
      type: PostedTransactionResponse,
      headers: {
        [REPLAYED_HEADER]: {
          description: '"true" if this is the stored response of an earlier request',
          schema: { type: 'string', enum: ['true', 'false'] },
        },
      },
    }),
    ApiErrors(
      HttpStatus.BAD_REQUEST,
      HttpStatus.UNAUTHORIZED,
      HttpStatus.NOT_FOUND,
      HttpStatus.CONFLICT,
      HttpStatus.SERVICE_UNAVAILABLE,
    ),
  );
}
