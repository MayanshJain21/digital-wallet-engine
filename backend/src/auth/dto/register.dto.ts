import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Length, Matches, MaxLength } from 'class-validator';
import { IsAccountEmail } from './account-email.decorator';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export class RegisterDto {
  @IsAccountEmail()
  email: string;

  @ApiProperty({
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: PASSWORD_MAX_LENGTH,
    example: 'correct horse battery',
  })
  @IsString()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH)
  password: string;

  @ApiProperty({ maxLength: 120, example: 'Asha Verma' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().replace(/ {2,}/g, ' ') : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  @Matches(/^[^\p{Cc}<>]*$/u, { message: 'fullName contains characters that are not allowed' })
  fullName: string;
}
