import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthUser } from '@hr/shared';

/** The authenticated user, set by JwtAuthGuard. Always use this, never an id from the request body. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const request = ctx.switchToHttp().getRequest<{ user: AuthUser }>();
  return request.user;
});
