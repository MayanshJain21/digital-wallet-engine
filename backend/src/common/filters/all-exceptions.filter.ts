import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { isTemporaryDatabaseError } from '../../database/temporary-database-error';
import type { ErrorDetail, ErrorResponse } from './error-response.dto';

type ErrorSummary = Pick<ErrorResponse, 'statusCode' | 'code' | 'message' | 'details'>;

const INTERNAL_ERROR: ErrorSummary = {
  statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
  code: 'INTERNAL_SERVER_ERROR',
  message: 'An unexpected error occurred',
};

const TEMPORARILY_UNAVAILABLE: ErrorSummary = {
  statusCode: HttpStatus.SERVICE_UNAVAILABLE,
  code: 'TEMPORARILY_UNAVAILABLE',
  message: 'The service is temporarily unavailable. Please try again.',
};

/** Gives every failure the same shape and keeps internal error details out of responses. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const summary = summarize(exception);

    if (summary.statusCode >= 500) {
      this.logger.error(exception instanceof Error ? exception : { err: exception });
    }

    if (response.headersSent) {
      response.end();
      return;
    }

    const body: ErrorResponse = {
      ...summary,
      path: request.originalUrl.split('?')[0] ?? '',
      // Always a string: see genReqId in the logger options.
      requestId: request.id as string,
      timestamp: new Date().toISOString(),
    };
    response.status(summary.statusCode).json(body);
  }
}

function summarize(exception: unknown): ErrorSummary {
  if (exception instanceof HttpException) {
    return summarizeHttpException(exception);
  }

  // Express middleware (such as the body parser) raises http-errors, not HttpException.
  if (isClientHttpError(exception)) {
    return {
      statusCode: exception.statusCode,
      code: codeFor(exception.statusCode),
      message: exception.message,
    };
  }

  return isTemporaryDatabaseError(exception) ? TEMPORARILY_UNAVAILABLE : INTERNAL_ERROR;
}

function summarizeHttpException(exception: HttpException): ErrorSummary {
  const statusCode = exception.getStatus();
  const payload = exception.getResponse();
  const custom: { code?: unknown; details?: unknown } = typeof payload === 'object' ? payload : {};

  return {
    statusCode,
    code: typeof custom.code === 'string' ? custom.code : codeFor(statusCode),
    message: exception.message,
    ...(Array.isArray(custom.details) ? { details: custom.details as ErrorDetail[] } : {}),
  };
}

function isClientHttpError(error: unknown): error is Error & { statusCode: number } {
  return (
    error instanceof Error &&
    'statusCode' in error &&
    typeof error.statusCode === 'number' &&
    error.statusCode >= 400 &&
    error.statusCode < 500 &&
    'expose' in error &&
    error.expose === true
  );
}

function codeFor(statusCode: number): string {
  return HttpStatus[statusCode] ?? 'ERROR';
}
