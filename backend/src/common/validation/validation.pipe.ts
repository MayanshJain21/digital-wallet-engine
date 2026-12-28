import { BadRequestException, type ValidationError, ValidationPipe } from '@nestjs/common';
import type { ErrorDetail } from '../filters/error-response.dto';

/** Rejects unknown properties so that clients cannot smuggle in fields such as a role. */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors) =>
      new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Request validation failed',
        details: errors.flatMap((error) => flatten(error)),
      }),
  });
}

function flatten(error: ValidationError, parent = ''): ErrorDetail[] {
  const field = parent ? `${parent}.${error.property}` : error.property;
  const own = error.constraints ? [{ field, messages: Object.values(error.constraints) }] : [];
  return [...own, ...(error.children ?? []).flatMap((child) => flatten(child, field))];
}
