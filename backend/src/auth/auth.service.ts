import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import type { EnvironmentVariables } from '../config/environment';
import type { UserProfile } from '../users/dto/user-profile.dto';
import { RoleName } from '../users/entities/role.entity';
import { UserStatus } from '../users/entities/user.entity';
import { toProfile, UsersService } from '../users/users.service';
import type { AccessTokenPayload } from './access-token';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import type { TokenResponse } from './dto/token-response.dto';
import { PasswordService } from './password.service';
import { type IssuedRefreshToken, SessionsService } from './sessions.service';

export interface SignedIn {
  response: TokenResponse;
  refreshToken: IssuedRefreshToken;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async register(input: RegisterDto): Promise<UserProfile> {
    const passwordHash = await this.passwords.hash(input.password);

    return this.dataSource.transaction((manager) =>
      this.users.create(
        manager,
        { email: input.email, fullName: input.fullName, passwordHash },
        RoleName.User,
      ),
    );
  }

  /** Unknown email, wrong password and suspended account are indistinguishable to the caller. */
  async login(input: LoginDto): Promise<SignedIn> {
    const user = await this.users.findCredentials(input.email);
    const passwordMatches = await this.passwords.verify(user?.passwordHash, input.password);

    if (!user || !passwordMatches || user.status !== UserStatus.Active) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Email or password is incorrect',
      });
    }

    const refreshToken = await this.sessions.start(user.id);
    const roles = await this.users.findRoles(user.id);
    return this.signIn(toProfile(user, roles), refreshToken);
  }

  async refresh(token: string | undefined): Promise<SignedIn> {
    const result = token ? await this.sessions.rotate(token) : ({ outcome: 'invalid' } as const);

    if (result.outcome === 'already-used') {
      throw new ConflictException({
        code: 'REFRESH_TOKEN_ALREADY_USED',
        message: 'Another request has just refreshed this session. Retry with the new cookie.',
      });
    }
    // Suspended users fail here even though their token was valid.
    const active =
      result.outcome === 'rotated'
        ? await this.sessions.findActiveUser(result.issued.sessionId, result.userId)
        : null;
    if (result.outcome !== 'rotated' || !active) {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'The session has ended. Sign in again.',
      });
    }

    return this.signIn(active.profile, result.issued);
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.sessions.revoke(token);
  }

  private async signIn(user: UserProfile, refreshToken: IssuedRefreshToken): Promise<SignedIn> {
    const payload: AccessTokenPayload = { sub: user.id, sid: refreshToken.sessionId };
    return {
      refreshToken,
      response: {
        accessToken: await this.jwt.signAsync(payload),
        tokenType: 'Bearer',
        expiresIn: this.config.get('JWT_ACCESS_TTL_SECONDS', { infer: true }),
        user,
      },
    };
  }
}
