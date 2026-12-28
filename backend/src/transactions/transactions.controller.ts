import { Body, Controller, Get, Header, HttpStatus, Param, Post, Query, Res } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiErrors } from '../common/filters/api-errors.decorator';
import { parseAmountPaise } from '../common/money/paise';
import {
  ApiIdempotencyKey,
  IdempotencyKeyHeader,
  REPLAYED_HEADER,
} from '../idempotency/idempotency-key.decorator';
import { DepositRequest } from './dto/deposit-request.dto';
import { ListTransactionsQuery, TransactionParams } from './dto/list-transactions.query';
import {
  DepositResponse,
  TransactionPage,
  TransactionResponse,
} from './dto/transaction-responses.dto';
import { TransactionsService } from './transactions.service';

@ApiTags('transactions')
@ApiBearerAuth()
@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactions: TransactionsService) {}

  @Post('deposit')
  @Header('Cache-Control', 'no-store')
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Add simulated money to your wallet',
    description: `No real payment takes place. Repeating a request with the same key returns the original response with "${REPLAYED_HEADER}: true" and does not add money again. A failed request does not use up its key.`,
  })
  @ApiCreatedResponse({
    type: DepositResponse,
    headers: {
      [REPLAYED_HEADER]: {
        description: '"true" if this is the stored response of an earlier request',
        schema: { type: 'string', enum: ['true', 'false'] },
      },
    },
  })
  @ApiErrors(
    HttpStatus.BAD_REQUEST,
    HttpStatus.UNAUTHORIZED,
    HttpStatus.NOT_FOUND,
    HttpStatus.CONFLICT,
  )
  async deposit(
    @CurrentUser() user: AuthenticatedUser,
    @IdempotencyKeyHeader() idempotencyKey: string,
    @Body() body: DepositRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<DepositResponse> {
    const result = await this.transactions.deposit(
      user.profile.id,
      parseAmountPaise(body.amountMinor),
      idempotencyKey,
    );
    response.setHeader(REPLAYED_HEADER, String(result.replayed));
    return result.response;
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'List your transactions, newest first' })
  @ApiOkResponse({ type: TransactionPage })
  @ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.NOT_FOUND)
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListTransactionsQuery,
  ): Promise<TransactionPage> {
    return this.transactions.list(user.profile.id, query);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Return one of your transactions' })
  @ApiOkResponse({ type: TransactionResponse })
  @ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.NOT_FOUND)
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: TransactionParams,
  ): Promise<TransactionResponse> {
    return this.transactions.get(user.profile.id, params.id);
  }
}
