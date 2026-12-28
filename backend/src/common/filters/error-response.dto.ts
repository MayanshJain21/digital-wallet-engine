import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ErrorDetail {
  @ApiProperty({ example: 'amount' })
  field: string;

  @ApiProperty({ type: [String], example: ['amount must be a positive integer string'] })
  messages: string[];
}

export class ErrorResponse {
  @ApiProperty({ example: 400 })
  statusCode: number;

  @ApiProperty({ example: 'VALIDATION_FAILED', description: 'Stable, machine-readable code' })
  code: string;

  @ApiProperty({ example: 'Request validation failed' })
  message: string;

  @ApiPropertyOptional({ type: [ErrorDetail] })
  details?: ErrorDetail[];

  @ApiProperty({ example: '/api/v1/health/live' })
  path: string;

  @ApiProperty({ example: '7b0c1b0e-6f0e-4a57-9d3f-0f2f5f0f8f11' })
  requestId: string;

  @ApiProperty({ format: 'date-time' })
  timestamp: string;
}
