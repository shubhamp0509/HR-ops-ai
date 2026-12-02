import type { AuthUser } from '@hr/shared';

/**
 * Verifies who a user is. LocalAuthProvider checks a password hash; an OIDC provider
 * (Azure AD / Google) can replace it later without changing guards or controllers.
 */
export interface AuthProvider {
  verifyCredentials(email: string, password: string): Promise<AuthUser | null>;
}

export const AUTH_PROVIDER = Symbol('AUTH_PROVIDER');
