import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AuthUser } from '@hr/shared';
import { AuthService } from './auth.service';

const asha: AuthUser = {
  id: '6f1c1e2a-6d0e-4a8e-9a33-0d3b8f1a2b4c',
  email: 'asha.patil@example.com',
  name: 'Asha Patil',
  role: 'employee',
  employeeId: 'E1001',
};

function makeService(verified: AuthUser | null) {
  const jwt = new JwtService({ secret: 'x'.repeat(40), signOptions: { expiresIn: 60 } });
  const provider = { verifyCredentials: jest.fn(async () => verified) };
  return { service: new AuthService(provider, jwt), jwt };
}

describe('AuthService', () => {
  it('issues a token that verifies back to the same user', async () => {
    const { service } = makeService(asha);
    const { user, token } = await service.login(asha.email, 'pw');
    expect(user).toEqual(asha);
    await expect(service.verifyToken(token)).resolves.toEqual(asha);
  });

  it('rejects bad credentials with 401', async () => {
    const { service } = makeService(null);
    await expect(service.login(asha.email, 'wrong')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('returns null for tampered, foreign or malformed tokens', async () => {
    const { service } = makeService(asha);
    const { token } = await service.login(asha.email, 'pw');
    const tampered = token.slice(0, -2) + (token.endsWith('aa') ? 'bb' : 'aa');
    const foreign = await new JwtService({ secret: 'y'.repeat(40) }).signAsync({ sub: asha.id });

    await expect(service.verifyToken(tampered)).resolves.toBeNull();
    await expect(service.verifyToken(foreign)).resolves.toBeNull();
    await expect(service.verifyToken('garbage')).resolves.toBeNull();
  });

  it('returns null when the payload carries an unknown role', async () => {
    const { service, jwt } = makeService(asha);
    const token = await jwt.signAsync({ sub: asha.id, email: asha.email, name: asha.name, role: 'superuser', employeeId: 'E1001' });
    await expect(service.verifyToken(token)).resolves.toBeNull();
  });
});
