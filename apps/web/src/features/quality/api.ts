import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EvalRunDetail, EvalRunSummary, GradeReviewRequest, MetricsSummary, ReviewQueue, StartEvalRunRequest } from '@hr/shared';
import { api } from '@/lib/api';

export const qualityKeys = {
  metrics: (days: number) => ['quality', 'metrics', days] as const,
  runs: ['quality', 'eval-runs'] as const,
  run: (id: string) => ['quality', 'eval-runs', id] as const,
  reviews: (status: 'pending' | 'reviewed') => ['quality', 'reviews', status] as const,
};

const active = (status: string | undefined) => status === 'queued' || status === 'running';

export function useMetrics(days: number) {
  return useQuery({ queryKey: qualityKeys.metrics(days), queryFn: () => api<MetricsSummary>(`/quality/metrics?days=${days}`) });
}

export function useEvalRuns() {
  return useQuery({
    queryKey: qualityKeys.runs,
    queryFn: () => api<EvalRunSummary[]>('/quality/eval-runs'),
    refetchInterval: (q) => (q.state.data?.some((r) => active(r.status)) ? 10_000 : false),
  });
}

export function useEvalRun(id: string) {
  return useQuery({
    queryKey: qualityKeys.run(id),
    queryFn: () => api<EvalRunDetail>(`/quality/eval-runs/${id}`),
    refetchInterval: (q) => (active(q.state.data?.status) ? 10_000 : false),
  });
}

export function useStartEvalRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: StartEvalRunRequest) => api<EvalRunSummary>('/quality/eval-runs', { method: 'POST', json: body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qualityKeys.runs }),
  });
}

export function useReviewQueue(status: 'pending' | 'reviewed') {
  return useQuery({ queryKey: qualityKeys.reviews(status), queryFn: () => api<ReviewQueue>(`/quality/reviews?status=${status}`) });
}

export function useGradeReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: GradeReviewRequest }) => api<void>(`/quality/reviews/${id}`, { method: 'POST', json: body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['quality', 'reviews'] });
      void qc.invalidateQueries({ queryKey: ['quality', 'metrics'] });
    },
  });
}

export function useSampleReviews() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ added: number }>('/quality/reviews/sample', { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['quality', 'reviews'] }),
  });
}
