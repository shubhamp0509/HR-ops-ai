import { Loader2 } from 'lucide-react';
import type { PolicyVersionStatus } from '@hr/shared';
import { STATUS_LABELS } from '@/app/labels';
import { Badge } from '@/components/ui/badge';

export function StatusBadge({
  status,
  processing = false,
  error = false,
}: {
  status: PolicyVersionStatus;
  processing?: boolean;
  error?: boolean;
}) {
  if (error) return <Badge variant="destructive">Failed</Badge>;
  const variant = status === 'live' ? 'success' : status === 'retired' ? 'outline' : status === 'approved' ? 'default' : status === 'parsed' ? 'warning' : 'secondary';
  return (
    <Badge variant={variant}>
      {processing && <Loader2 className="size-3 animate-spin" aria-hidden />}
      {STATUS_LABELS[status]}
    </Badge>
  );
}
