import { applyDecorators, HttpStatus } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { ErrorResponse } from './error-response.dto';

const DESCRIPTIONS: Partial<Record<HttpStatus, string>> = {
  [HttpStatus.BAD_REQUEST]: 'The request is invalid. "details" lists each invalid field.',
  [HttpStatus.UNAUTHORIZED]: 'The credentials or token are missing, invalid or expired.',
  [HttpStatus.FORBIDDEN]: 'The caller is not allowed to do this.',
  [HttpStatus.NOT_FOUND]: 'The requested item does not exist.',
  [HttpStatus.CONFLICT]: 'The request conflicts with the current state.',
  [HttpStatus.TOO_MANY_REQUESTS]: 'Too many requests. See the Retry-After header.',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'A temporary failure. The same request can be sent again.',
};

/** Documents error responses, which all share one format. */
export function ApiErrors(...statuses: HttpStatus[]) {
  return applyDecorators(
    ...statuses.map((status) =>
      ApiResponse({ status, type: ErrorResponse, description: DESCRIPTIONS[status] ?? '' }),
    ),
  );
}
