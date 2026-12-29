import { Body, Controller, Get, Header, HttpStatus, Param, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiErrors } from '../common/filters/api-errors.decorator';
import { parseAmountPaise } from '../common/money/paise';
import { IdempotencyKeyHeader, REPLAYED_HEADER } from '../idempotency/idempotency-key.decorator';
import type { IdempotentResult } from '../idempotency/idempotency.service';
import { DepositRequest } from './dto/deposit-request.dto';
import { ListTransactionsQuery, TransactionParams } from './dto/list-transactions.query';
import {
  type PostedTransactionResponse,
  TransactionPage,
  TransactionResponse,
} from './dto/transaction-responses.dto';
import { TransferRequest } from './dto/transfer-request.dto';
import { WithdrawalRequest } from './dto/withdrawal-request.dto';
import { FinancialOperation } from './financial-operation.decorator';
import { TransactionsService } from './transactions.service';

@ApiTags('transactions')
@ApiBearerAuth()
@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactions: TransactionsService) {}

  @Post('deposit')
  @FinancialOperation({
    summary: 'Add simulated money to your wallet',
    description: 'No real payment takes place.',
  })
  async deposit(
    @CurrentUser() user: AuthenticatedUser,
    @IdempotencyKeyHeader() idempotencyKey: string,
    @Body() body: DepositRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PostedTransactionResponse> {
    return reply(
      response,
      await this.transactions.deposit(
        user.profile.id,
        parseAmountPaise(body.amountMinor),
        idempotencyKey,
      ),
    );
  }

  @Post('withdraw')
  @FinancialOperation({
    summary: 'Take simulated money out of your wallet',
    description: 'The withdrawal is simulated: nothing is sent to a bank.',
  })
  async withdraw(
    @CurrentUser() user: AuthenticatedUser,
    @IdempotencyKeyHeader() idempotencyKey: string,
    @Body() body: WithdrawalRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PostedTransactionResponse> {
    return reply(
      response,
      await this.transactions.withdraw(
        user.profile.id,
        parseAmountPaise(body.amountMinor),
        idempotencyKey,
      ),
    );
  }

  @Post('transfer')
  @FinancialOperation({
    summary: 'Send simulated money to another wallet',
    description: 'Both balances change together or not at all.',
  })
  async transfer(
    @CurrentUser() user: AuthenticatedUser,
    @IdempotencyKeyHeader() idempotencyKey: string,
    @Body() body: TransferRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PostedTransactionResponse> {
    return reply(
      response,
      await this.transactions.transfer(
        user.profile.id,
        {
          recipientWalletNumber: body.recipientWalletIdentifier,
          amountPaise: parseAmountPaise(body.amountMinor),
          description: body.description ?? null,
        },
        idempotencyKey,
      ),
    );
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

function reply<T>(response: Response, result: IdempotentResult<T>): T {
  response.setHeader(REPLAYED_HEADER, String(result.replayed));
  return result.response;
}
