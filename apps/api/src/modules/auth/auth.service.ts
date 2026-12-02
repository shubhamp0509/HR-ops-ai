import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthUserSchema, type AuthUser } from '@hr/shared';
import { AUTH_PROVIDER, type AuthProvider } from './auth-provider';

type JwtPayload = {
  sub: string;
  email: string;
  name: string;
  role: string;
  employeeId: string;
};

@Injectable()
export class AuthService {
  constructor(
    @Inject(AUTH_PROVIDER) private readonly provider: AuthProvider,
    private readonly jwt: JwtService,
  ) {}

  async login(email: string, password: string): Promise<{ user: AuthUser; token: string }> {
    const user = await this.provider.verifyCredentials(email, password);
    if (!user) throw new UnauthorizedException('Incorrect email or password');
    return { user, token: await this.issueToken(user) };
  }

  issueToken(user: AuthUser): Promise<string> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      employeeId: user.employeeId,
    };
    return this.jwt.signAsync(payload);
  }

  /** Returns the user for a valid token, or null for a missing, expired, tampered or malformed one. */
  async verifyToken(token: string): Promise<AuthUser | null> {
    try {
      const payload = await this.jwt.verifyAsync<JwtPayload>(token);
      const parsed = AuthUserSchema.safeParse({
        id: payload.sub,
        email: payload.email,
        name: payload.name,
        role: payload.role,
        employeeId: payload.employeeId,
      });
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }
}
