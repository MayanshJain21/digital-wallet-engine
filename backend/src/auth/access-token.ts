/** Roles are deliberately absent: they are read from the database on every request. */
export interface AccessTokenPayload {
  /** User ID */
  sub: string;
  /** Session ID */
  sid: string;
}

export const ACCESS_TOKEN_ALGORITHM = 'HS256';
