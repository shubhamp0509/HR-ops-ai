import { NavLink, Route, Routes } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { EvalRunPage } from './EvalRunPage';
import { EvalRunsPanel } from './EvalRunsPanel';
import { MetricsPanel } from './MetricsPanel';
import { ReviewQueuePanel } from './ReviewQueuePanel';

const TABS = [
  { to: '/quality', label: 'Metrics', end: true },
  { to: '/quality/reviews', label: 'Review queue', end: false },
  { to: '/quality/evals', label: 'Eval runs', end: false },
];

export function QualityPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Quality</h1>
        <p className="text-sm text-muted-foreground">How the assistant is doing against the PRD targets, HR's review of real answers, and the release gate.</p>
      </div>
      <nav aria-label="Quality sections" className="flex gap-1 border-b">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              cn(
                '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
                isActive ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
              )
            }
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Routes>
        <Route index element={<MetricsPanel />} />
        <Route path="reviews" element={<ReviewQueuePanel />} />
        <Route path="evals" element={<EvalRunsPanel />} />
        <Route path="evals/:runId" element={<EvalRunPage />} />
      </Routes>
    </div>
  );
}
