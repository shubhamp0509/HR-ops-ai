import { Body, Controller, Get, HttpCode, Inject, Post, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { LoginRequestSchema, type AuthUser, type LoginRequest, type MeResponse } from '@hr/shared';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { durationToSeconds, type Env } from '../../config/env';
import { HRMS_ADAPTER, type HrmsAdapter } from '../hrms/hrms.adapter';
import { SESSION_COOKIE } from './auth.constants';
import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<Env, true>,
    @Inject(HRMS_ADAPTER) private readonly hrms: HrmsAdapter,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(LoginRequestSchema)) body: LoginRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MeResponse> {
    const { user, token } = await this.auth.login(body.email, body.password);
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: this.config.get('COOKIE_SECURE', { infer: true }),
      sameSite: 'strict',
      path: '/',
      maxAge: durationToSeconds(this.config.get('JWT_EXPIRES_IN', { infer: true })) * 1000,
    });
    return { user, profile: await this.hrms.getProfile(user.employeeId) };
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response): void {
    res.clearCookie(SESSION_COOKIE, { path: '/' });
  }

  @Get('me')
  async me(@CurrentUser() user: AuthUser): Promise<MeResponse> {
    return { user, profile: await this.hrms.getProfile(user.employeeId) };
  }
}
