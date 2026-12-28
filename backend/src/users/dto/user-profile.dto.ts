import { ApiProperty } from '@nestjs/swagger';
import { RoleName } from '../entities/role.entity';

/** The only representation of a user that leaves the API. */
export class UserProfile {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'asha@example.com' })
  email: string;

  @ApiProperty({ example: 'Asha Verma' })
  fullName: string;

  @ApiProperty({ enum: RoleName, isArray: true, example: [RoleName.User] })
  roles: RoleName[];

  @ApiProperty({ format: 'date-time' })
  createdAt: string;
}
