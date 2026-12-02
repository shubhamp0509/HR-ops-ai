import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api';
import { useAuth } from './auth-context';

const DEV_ACCOUNTS = [
  ['asha.patil@example.com', 'Employee · Maharashtra'],
  ['ravi.kumar@example.com', 'Employee · Karnataka'],
  ['priya.nair@example.com', 'HR agent'],
  ['vikram.rao@example.com', 'Policy owner'],
  ['meera.iyer@example.com', 'HR admin'],
  ['kabir.shah@example.com', 'Legal'],
] as const;

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (user) return <Navigate to="/" replace />;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from !== '/login' ? from : '/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? 'Incorrect email or password.' : 'Could not sign in. Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="grid min-h-svh place-items-center bg-muted/40 px-4">
      <div className="w-full max-w-sm space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">HR Assistant</CardTitle>
            <CardDescription>Sign in with your work account.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSubmit} className="space-y-4" noValidate>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={submitting || !email || !password}>
                {submitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
          </CardContent>
        </Card>

        {import.meta.env.DEV && (
          <div className="rounded-lg border bg-card p-4 text-xs text-muted-foreground">
            <p className="mb-2 font-medium text-foreground">Dev accounts (password: Passw0rd!)</p>
            <ul className="space-y-1">
              {DEV_ACCOUNTS.map(([account, label]) => (
                <li key={account}>
                  <button type="button" className="hover:text-foreground hover:underline" onClick={() => setEmail(account)}>
                    {account}
                  </button>{' '}
                  · {label}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </main>
  );
}
