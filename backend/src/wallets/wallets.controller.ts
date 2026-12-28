import { Controller, Get, Header, HttpStatus, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiErrors } from '../common/filters/api-errors.decorator';
import { RateLimited } from '../rate-limiting/rate-limited.decorator';
import { RecipientParams } from './dto/recipient-params.dto';
import {
  RecipientResponse,
  WalletBalanceResponse,
  WalletResponse,
  WalletStatusResponse,
} from './dto/wallet-responses.dto';
import { WalletsService } from './wallets.service';

/** Read-only. The owner always comes from the access token, never from the request. */
@ApiTags('wallets')
@ApiBearerAuth()
@Controller('wallets')
export class WalletsController {
  constructor(private readonly wallets: WalletsService) {}

  @Get('me')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Return your wallet' })
  @ApiOkResponse({ type: WalletResponse })
  @ApiErrors(HttpStatus.UNAUTHORIZED, HttpStatus.NOT_FOUND)
  async getWallet(@CurrentUser() user: AuthenticatedUser): Promise<WalletResponse> {
    return WalletResponse.from(await this.wallets.getByOwner(user.profile.id));
  }

  @Get('me/balance')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Return your balance' })
  @ApiOkResponse({ type: WalletBalanceResponse })
  @ApiErrors(HttpStatus.UNAUTHORIZED, HttpStatus.NOT_FOUND)
  async getBalance(@CurrentUser() user: AuthenticatedUser): Promise<WalletBalanceResponse> {
    return WalletBalanceResponse.from(await this.wallets.getByOwner(user.profile.id));
  }

  @Get('me/status')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Return the status of your wallet' })
  @ApiOkResponse({ type: WalletStatusResponse })
  @ApiErrors(HttpStatus.UNAUTHORIZED, HttpStatus.NOT_FOUND)
  async getStatus(@CurrentUser() user: AuthenticatedUser): Promise<WalletStatusResponse> {
    return WalletStatusResponse.from(await this.wallets.getByOwner(user.profile.id));
  }

  @Get('recipients/:walletNumber')
  @RateLimited('recipient-lookup')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Confirm who owns a wallet number',
    description:
      'Needs the exact number. A wallet that cannot be paid gives the same answer as one that does not exist.',
  })
  @ApiOkResponse({ type: RecipientResponse })
  @ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.NOT_FOUND)
  async findRecipient(@Param() params: RecipientParams): Promise<RecipientResponse> {
    return RecipientResponse.from(await this.wallets.findRecipient(params.walletNumber));
  }
}
