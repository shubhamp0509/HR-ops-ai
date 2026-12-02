import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthUser } from '@hr/shared';
import { IS_PUBLIC_KEY, ROLES_KEY } from './auth.constants';
import type { AuthService } from './auth.service';
import { extractToken, JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';

const user: AuthUser = {
  id: '6f1c1e2a-6d0e-4a8e-9a33-0d3b8f1a2b4c',
  email: 'priya.nair@example.com',
  name: 'Priya Nair',
  role: 'hr_agent',
  employeeId: 'E2001',
};

function context(request: Record<string, unknown>, metadata: Record<string, unknown> = {}) {
  const handler = () => undefined;
  const reflector = new Reflector();
  jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => metadata[key as string]);
  const ctx = {
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { ctx, reflector };
}

describe('extractToken', () => {
  it('prefers the Bearer header, then the session cookie', () => {
    expect(extractToken({ headers: { authorization: 'Bearer abc' }, cookies: { hr_session: 'xyz' } })).toBe('abc');
    expect(extractToken({ headers: {}, cookies: { hr_session: 'xyz' } })).toBe('xyz');
    expect(extractToken({ headers: {}, cookies: {} })).toBeNull();
  });
});

describe('JwtAuthGuard', () => {
  const auth = { verifyToken: jest.fn(async (t: string) => (t === 'good' ? user : null)) } as unknown as AuthService;

  it('lets public routes through without a token', async () => {
    const { ctx, reflector } = context({ headers: {}, cookies: {} }, { [IS_PUBLIC_KEY]: true });
    await expect(new JwtAuthGuard(reflector, auth).canActivate(ctx)).resolves.toBe(true);
  });

  it('attaches the user for a valid token', async () => {
    const request: Record<string, unknown> = { headers: {}, cookies: { hr_session: 'good' } };
    const { ctx, reflector } = context(request);
    await expect(new JwtAuthGuard(reflector, auth).canActivate(ctx)).resolves.toBe(true);
    expect(request.user).toEqual(user);
  });

  it('rejects a missing or invalid token with 401', async () => {
    for (const cookies of [{}, { hr_session: 'bad' }]) {
      const { ctx, reflector } = context({ headers: {}, cookies });
      await expect(new JwtAuthGuard(reflector, auth).canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    }
  });
});

describe('RolesGuard', () => {
  it('allows any signed-in user when no roles are required', () => {
    const { ctx, reflector } = context({ user });
    expect(new RolesGuard(reflector).canActivate(ctx)).toBe(true);
  });

  it('allows a matching role and forbids others', () => {
    const allowed = context({ user }, { [ROLES_KEY]: ['hr_agent', 'hr_admin'] });
    expect(new RolesGuard(allowed.reflector).canActivate(allowed.ctx)).toBe(true);

    const denied = context({ user }, { [ROLES_KEY]: ['legal'] });
    expect(() => new RolesGuard(denied.reflector).canActivate(denied.ctx)).toThrow(ForbiddenException);
  });
});
