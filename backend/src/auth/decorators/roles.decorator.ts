import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiForbiddenResponse } from '@nestjs/swagger';
import { ErrorResponse } from '../../common/filters/error-response.dto';
import type { RoleName } from '../../users/entities/role.entity';

export const REQUIRED_ROLES = 'auth:required-roles';

/** Requires at least one of the given roles. */
export const Roles = (...roles: [RoleName, ...RoleName[]]) =>
  applyDecorators(
    SetMetadata(REQUIRED_ROLES, roles),
    ApiForbiddenResponse({
      type: ErrorResponse,
      description: `Requires role: ${roles.join(' or ')}`,
    }),
  );
