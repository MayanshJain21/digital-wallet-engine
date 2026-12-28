import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiErrors } from '../common/filters/api-errors.decorator';
import type { EnvironmentVariables } from '../config/environment';
import { UserProfile } from '../users/dto/user-profile.dto';
import { AuthService, type SignedIn } from './auth.service';
import type { AuthenticatedUser } from './authenticated-user';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { TokenResponse } from './dto/token-response.dto';
import { CsrfGuard } from './guards/csrf.guard';
import {
  clearRefreshCookie,
  readRefreshCookie,
  REFRESH_COOKIE,
  setRefreshCookie,
} from './refresh-cookie';
import { AuthThrottlerGuard } from './throttling/auth-throttler.guard';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  private readonly secureCookies: boolean;

  constructor(
    private readonly auth: AuthService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.secureCookies = config.get('COOKIE_SECURE', { infer: true });
  }

  @Public()
  @UseGuards(AuthThrottlerGuard)
  @Post('register')
  @ApiOperation({ summary: 'Create an account with the USER role' })
  @ApiCreatedResponse({ type: UserProfile })
  @ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.CONFLICT, HttpStatus.TOO_MANY_REQUESTS)
  register(@Body() body: RegisterDto): Promise<UserProfile> {
    return this.auth.register(body);
  }

  @Public()
  @UseGuards(CsrfGuard, AuthThrottlerGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Sign in',
    description: `Returns an access token and sets the refresh token as the HttpOnly cookie "${REFRESH_COOKIE}".`,
  })
  @ApiOkResponse({ type: TokenResponse })
  @ApiErrors(
    HttpStatus.BAD_REQUEST,
    HttpStatus.UNAUTHORIZED,
    HttpStatus.FORBIDDEN,
    HttpStatus.TOO_MANY_REQUESTS,
  )
  async login(
    @Body() body: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<TokenResponse> {
    return this.respond(response, await this.auth.login(body));
  }

  @Public()
  @UseGuards(CsrfGuard, AuthThrottlerGuard)
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiCookieAuth(REFRESH_COOKIE)
  @ApiOperation({
    summary: 'Exchange the refresh cookie for new tokens',
    description:
      'Each refresh token works once. Reusing an old one ends the session. A 409 means a parallel request won; retry with the cookie it received.',
  })
  @ApiOkResponse({ type: TokenResponse })
  @ApiErrors(
    HttpStatus.UNAUTHORIZED,
    HttpStatus.FORBIDDEN,
    HttpStatus.CONFLICT,
    HttpStatus.TOO_MANY_REQUESTS,
  )
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<TokenResponse> {
    try {
      return this.respond(response, await this.auth.refresh(readRefreshCookie(request)));
    } catch (error) {
      // Not on 409: the parallel request has already replaced the cookie with a valid one.
      if (error instanceof UnauthorizedException) clearRefreshCookie(response, this.secureCookies);
      throw error;
    }
  }

  @Public()
  @UseGuards(CsrfGuard, AuthThrottlerGuard)
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth(REFRESH_COOKIE)
  @ApiOperation({
    summary: 'End the session of the refresh cookie',
    description:
      'Its access tokens stop working immediately. Succeeds even if the session has already ended.',
  })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.FORBIDDEN, HttpStatus.TOO_MANY_REQUESTS)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(readRefreshCookie(request));
    clearRefreshCookie(response, this.secureCookies);
  }

  @Get('me')
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Return the signed-in user' })
  @ApiOkResponse({ type: UserProfile })
  @ApiErrors(HttpStatus.UNAUTHORIZED)
  me(@CurrentUser() user: AuthenticatedUser): UserProfile {
    return user.profile;
  }

  private respond(response: Response, { response: body, refreshToken }: SignedIn): TokenResponse {
    setRefreshCookie(response, refreshToken, this.secureCookies);
    return body;
  }
}
