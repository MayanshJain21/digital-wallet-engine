import { ApiProperty } from '@nestjs/swagger';

export class LivenessResponse {
  @ApiProperty({ enum: ['ok'] })
  status: 'ok';

  @ApiProperty({ example: 42 })
  uptimeSeconds: number;

  @ApiProperty({ format: 'date-time' })
  timestamp: string;
}
