import { ApiProperty } from '@nestjs/swagger';
import { CURRENCY, type Currency } from '../../common/currency';
import { type Wallet, WalletStatus } from '../entities/wallet.entity';

const ApiWalletNumber = () => ApiProperty({ example: 'DW004217783095' });
const ApiCurrency = () => ApiProperty({ enum: [CURRENCY] });
const ApiPaise = () =>
  ApiProperty({
    type: String,
    pattern: '^[0-9]+$',
    example: '150000',
    description:
      'Whole paise as a decimal string: "150000" is ₹1,500.00. Do not parse it as a floating-point number.',
  });
const ApiWalletStatus = () =>
  ApiProperty({
    enum: WalletStatus,
    description:
      'ACTIVE: fully usable. FROZEN: restricted by the platform. CLOSED: permanently ended, with a zero balance.',
  });

export class WalletResponse {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiWalletNumber()
  walletNumber: string;

  @ApiCurrency()
  currency: Currency;

  @ApiPaise()
  balancePaise: string;

  @ApiWalletStatus()
  status: WalletStatus;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt: string;

  static from(wallet: Wallet): WalletResponse {
    return {
      id: wallet.id,
      walletNumber: wallet.walletNumber,
      currency: wallet.currency,
      balancePaise: wallet.balancePaise.toString(),
      status: wallet.status,
      createdAt: wallet.createdAt.toISOString(),
      updatedAt: wallet.updatedAt.toISOString(),
    };
  }
}

export class WalletBalanceResponse {
  @ApiWalletNumber()
  walletNumber: string;

  @ApiCurrency()
  currency: Currency;

  @ApiPaise()
  balancePaise: string;

  static from(wallet: Wallet): WalletBalanceResponse {
    return {
      walletNumber: wallet.walletNumber,
      currency: wallet.currency,
      balancePaise: wallet.balancePaise.toString(),
    };
  }
}

export class WalletStatusResponse {
  @ApiWalletNumber()
  walletNumber: string;

  @ApiWalletStatus()
  status: WalletStatus;

  static from(wallet: Wallet): WalletStatusResponse {
    return { walletNumber: wallet.walletNumber, status: wallet.status };
  }
}

export class RecipientResponse {
  @ApiWalletNumber()
  walletNumber: string;

  @ApiProperty({
    example: 'Asha V.',
    description: 'First name and last initial, to confirm the recipient before paying',
  })
  displayName: string;

  static from(recipient: { walletNumber: string; fullName: string }): RecipientResponse {
    return {
      walletNumber: recipient.walletNumber,
      displayName: abbreviateName(recipient.fullName),
    };
  }
}

/** Splits by code point, so an initial outside the basic Unicode range is not cut in half. */
export function abbreviateName(fullName: string): string {
  const names = fullName.split(/\s+/u).filter(Boolean);
  const [first = '', last] = [names[0], names.length > 1 ? names.at(-1) : undefined];
  const initial = last ? [...last][0] : undefined;
  return initial ? `${first} ${initial.toUpperCase()}.` : first;
}
