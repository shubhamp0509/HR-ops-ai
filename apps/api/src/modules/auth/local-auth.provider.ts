import { Inject, Injectable } from '@nestjs/common';
import { compare, hash } from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { users, type Db } from '@hr/db';
import type { AuthUser } from '@hr/shared';
import { DB } from '../../db/db.module';
import type { AuthProvider } from './auth-provider';

@Injectable()
export class LocalAuthProvider implements AuthProvider {
  /** Compared against when the email is unknown, so response time doesn't reveal which emails exist. */
  private dummyHash?: Promise<string>;

  constructor(@Inject(DB) private readonly db: Db) {}

  async verifyCredentials(email: string, password: string): Promise<AuthUser | null> {
    const [user] = await this.db.select().from(users).where(eq(users.email, email)).limit(1);

    if (!user?.passwordHash) {
      this.dummyHash ??= hash('unused-dummy-password', 10);
      await compare(password, await this.dummyHash);
      return null;
    }

    if (!(await compare(password, user.passwordHash))) return null;

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      employeeId: user.employeeId,
    };
  }
}
