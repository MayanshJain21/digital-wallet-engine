import { ApiProperty } from '@nestjs/swagger';

export type DependencyStatus = 'up' | 'down';

export class DependencyChecks {
  @ApiProperty({ enum: ['up', 'down'] })
  postgres: DependencyStatus;

  @ApiProperty({ enum: ['up', 'down'] })
  redis: DependencyStatus;
}

export class ReadinessResponse {
  @ApiProperty({ enum: ['ok', 'unavailable'] })
  status: 'ok' | 'unavailable';

  @ApiProperty({ type: DependencyChecks })
  checks: DependencyChecks;

  @ApiProperty({ format: 'date-time' })
  timestamp: string;
}
