import { LogOut } from 'lucide-react';
import { Outlet, useNavigate } from 'react-router-dom';
import { ROLE_LABELS } from '@/app/features';
import { useAuth } from '@/features/auth/auth-context';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { SideNav } from './SideNav';

export function AppShell() {
  const { user, profile, logout } = useAuth();
  const navigate = useNavigate();
  if (!user) return null;

  async function onLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex h-14 items-center justify-between border-b bg-card px-4">
        <span className="font-semibold">HR Assistant</span>
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden sm:inline">{user.name}</span>
          <Badge variant="secondary">{ROLE_LABELS[user.role]}</Badge>
          {profile && (
            <span className="hidden text-muted-foreground md:inline">
              {profile.city} · {profile.grade}
            </span>
          )}
          <Button variant="ghost" size="sm" onClick={onLogout} aria-label="Sign out">
            <LogOut />
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        </div>
      </header>
      <div className="flex flex-1 flex-col md:flex-row">
        <aside className="border-b p-3 md:w-56 md:border-b-0 md:border-r">
          <SideNav role={user.role} />
        </aside>
        <main className="flex-1 p-4 md:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
