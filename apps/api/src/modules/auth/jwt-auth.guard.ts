import { Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { AuthUser } from '@hr/shared';
import { IS_PUBLIC_KEY, SESSION_COOKIE } from './auth.constants';
import { AuthService } from './auth.service';

/**
 * Global guard. Accepts the httpOnly session cookie (web app) or a Bearer token
 * (scripts, eval runner, other services).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const token = extractToken(request);
    if (!token) throw new UnauthorizedException();

    const user = await this.auth.verifyToken(token);
    if (!user) throw new UnauthorizedException();

    request.user = user;
    return true;
  }
}

export function extractToken(request: Pick<Request, 'headers' | 'cookies'>): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice('Bearer '.length).trim() || null;
  const cookie = (request.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
  return cookie || null;
}
