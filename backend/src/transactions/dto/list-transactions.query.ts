import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { EntryDirection } from '../../ledger/entities/entry-direction';
import { TransactionStatus, TransactionType } from '../entities/transaction.entity';

export class ListTransactionsQuery {
  @ApiPropertyOptional({ enum: TransactionType })
  @IsOptional()
  @IsEnum(TransactionType)
  type?: TransactionType;

  @ApiPropertyOptional({ enum: TransactionStatus })
  @IsOptional()
  @IsEnum(TransactionStatus)
  status?: TransactionStatus;

  @ApiPropertyOptional({
    enum: EntryDirection,
    description: 'CREDIT lists money coming in and DEBIT money going out.',
  })
  @IsOptional()
  @IsEnum(EntryDirection)
  direction?: EntryDirection;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value,
  )
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;

  @ApiPropertyOptional({ format: 'uuid', description: '"nextCursor" of the previous page' })
  @IsOptional()
  @IsUUID()
  cursor?: string;
}

export class TransactionParams {
  @IsUUID()
  id: string;
}
