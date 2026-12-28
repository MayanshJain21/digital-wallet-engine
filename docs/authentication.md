# Authentication and authorization

## Tokens

|              | Access token           | Refresh token                              |
| ------------ | ---------------------- | ------------------------------------------ |
| Format       | JWT signed with HS256  | 256 random bits                            |
| Lifetime     | 15 minutes             | Until the session ends, at most 7 days     |
| Sent as      | `Authorization` header | HttpOnly cookie, limited to `/api/v1/auth` |
| Client keeps | In memory              | In the browser's cookie store              |
| Server keeps | Nothing                | A SHA-256 hash                             |

An access token carries only a user ID and a session ID. On every request, the API verifies the signature, expiry, issuer and audience, then loads the session, user and roles from PostgreSQL. This costs two small queries, and in return logout, suspension and role changes take effect immediately.

## Sessions and rotation

Each sign-in creates a row in `auth_sessions`, and every refresh token belongs to one session. Refreshing marks the current token as used and issues its successor in one database transaction.

The session row is locked during a refresh, so concurrent requests take turns and only one can use a token. What happens to a token that was already used depends on when:

- **Within 10 seconds:** `409`. This is normally a second browser tab or a network retry. No token is issued and the session continues.
- **Later:** `401`, and the whole session is revoked. Two parties hold the same token, so one of them may be an attacker.

If a client loses the response to a refresh, its next attempt after 10 seconds ends the session and the user signs in again.

## Passwords

Passwords are hashed with Argon2id using 19 MiB of memory, 2 iterations and 1 lane, as recommended by OWASP. They need 12 to 128 characters, with no composition rules. Sign-in gives the same answer for an unknown email, a wrong password and a suspended account, and verifies a decoy hash for unknown emails so that timing does not reveal them.

Registration does reveal that an email is taken, because there is no email verification. Rate limiting slows down anyone testing addresses.

## Authorization

Every route requires an access token unless it is marked `@Public()`, so forgetting an annotation closes a route instead of opening it.

```ts
@Get('users')
@Roles(RoleName.Admin)
listUsers(@CurrentUser() user: AuthenticatedUser) {}
```

Registration always assigns `USER` and creates a [wallet](wallets.md) in the same transaction, and unknown request fields such as `role` are rejected. Administrators are created only with `npm run admin:create` and hold the `ADMIN` role alone.

## CSRF

Only sign-in, refresh and logout set or read the cookie. The cookie is `SameSite=Strict`, and these endpoints also reject browser requests from origins outside `CORS_ORIGINS`. Other endpoints need the `Authorization` header, which a foreign site cannot add.

## Rate limiting

| Limit                                | Default            |
| ------------------------------------ | ------------------ |
| Sign-in and registration, per client | 10 per minute each |
| Refresh and logout, per client       | 60 per minute each |
| Sign-in, per account                 | 20 per 15 minutes  |
| Recipient lookup, per user           | 20 per minute      |

Counters live in Redis and are shared by all API processes. If Redis is down, each process counts in memory, so limits still apply. The per-account limit slows distributed guessing, but it also means someone can block sign-in to an account for up to 15 minutes; existing sessions are unaffected.

Set `TRUST_PROXY_HOPS` to the exact number of reverse proxies. If it is too low, all clients share one limit. If it is too high, clients can forge their address.
