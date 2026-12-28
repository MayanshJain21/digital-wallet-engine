import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { IsAccountEmail } from './account-email.decorator';
import { PASSWORD_MAX_LENGTH } from './register.dto';

export class LoginDto {
  @IsAccountEmail()
  email: string;

  @ApiProperty({ maxLength: PASSWORD_MAX_LENGTH, example: 'correct horse battery' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;
}
