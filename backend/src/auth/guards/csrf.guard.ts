import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { EnvironmentVariables } from '../../config/environment';

/**
 * Protects endpoints that read or set the refresh cookie, in addition to SameSite=Strict.
 * Browsers always send Origin with POST requests and scripts cannot forge either header. Requests
 * with neither header come from non-browser clients, which are not exposed to CSRF.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly config: ConfigService<EnvironmentVariables, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const { headers } = context.switchToHttp().getRequest<Request>();
    const fetchSite = headers['sec-fetch-site'];
    if (fetchSite === 'same-origin') return true;

    const allowed =
      headers.origin === undefined
        ? fetchSite === undefined
        : this.config.get('CORS_ORIGINS', { infer: true }).includes(headers.origin);
    if (allowed) return true;

    throw new ForbiddenException({
      code: 'UNTRUSTED_ORIGIN',
      message: 'This request did not come from a trusted origin',
    });
  }
}
