import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, Matches, MaxLength } from 'class-validator';

/**
 * Trims and lower-cases the address, so uniqueness ignores case. Only ASCII is accepted, because
 * JavaScript and PostgreSQL can lower-case other characters differently.
 */
export function IsAccountEmail(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({ format: 'email', maxLength: 254, example: 'asha@example.com' }),
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim().toLowerCase() : value,
    ),
    MaxLength(254),
    IsEmail(),
    Matches(/^[\x21-\x7e]*$/, { message: 'email must contain only ASCII characters' }),
  );
}
