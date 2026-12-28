import type { CookieOptions, Request, Response } from 'express';
import type { IssuedRefreshToken } from './sessions.service';

export const REFRESH_COOKIE = 'refresh_token';

/** The path keeps the cookie away from every endpoint that does not need it. */
function cookieOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, secure, sameSite: 'strict', path: '/api/v1/auth' };
}

export function setRefreshCookie(
  response: Response,
  issued: IssuedRefreshToken,
  secure: boolean,
): void {
  response.cookie(REFRESH_COOKIE, issued.token, {
    ...cookieOptions(secure),
    expires: issued.expiresAt,
  });
}

export function clearRefreshCookie(response: Response, secure: boolean): void {
  response.clearCookie(REFRESH_COOKIE, cookieOptions(secure));
}

export function readRefreshCookie(request: Request): string | undefined {
  const value = (request.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
