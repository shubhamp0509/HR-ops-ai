import { NavLink } from 'react-router-dom';
import { featuresForRole, type Role } from '@hr/shared';
import { FEATURE_META } from '@/app/features';
import { cn } from '@/lib/utils';

export function SideNav({ role }: { role: Role }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {featuresForRole(role).map((feature) => {
        const { label, path, icon: Icon } = FEATURE_META[feature];
        return (
          <NavLink
            key={feature}
            to={path}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                isActive && 'bg-accent text-accent-foreground',
              )
            }
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </NavLink>
        );
      })}
    </nav>
  );
}
