import { ApiProperty } from '@nestjs/swagger';
import { UserProfile } from '../../users/dto/user-profile.dto';

/** The refresh token is not part of the body; it is only set as an HttpOnly cookie. */
export class TokenResponse {
  @ApiProperty({ description: 'Send as "Authorization: Bearer <token>". Keep in memory only.' })
  accessToken: string;

  @ApiProperty({ enum: ['Bearer'] })
  tokenType: 'Bearer';

  @ApiProperty({ example: 900, description: 'Access token lifetime in seconds' })
  expiresIn: number;

  @ApiProperty({ type: UserProfile })
  user: UserProfile;
}
