import { type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC } from '../decorators/public.decorator';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  override canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    return isPublic === true || super.canActivate(context);
  }

  /** `error` is an unexpected failure such as a lost database connection, not a bad token. */
  override handleRequest<TUser>(
    error: Error | null,
    user: TUser | false | null,
    info: unknown,
  ): TUser {
    if (error) throw error;
    if (user) return user;

    const expired = info instanceof Error && info.name === 'TokenExpiredError';
    throw new UnauthorizedException(
      expired
        ? { code: 'ACCESS_TOKEN_EXPIRED', message: 'The access token has expired' }
        : { code: 'UNAUTHENTICATED', message: 'A valid access token is required' },
    );
  }
}
