import { Loader2, MessageCircle } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { INBOX_VIEWS, type EscalationListItem, type InboxView } from '@hr/shared';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorText, formatAgo, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useInbox } from './api';
import { CATEGORY_LABELS, ESCALATION_STATUS_LABELS, REASON_LABELS } from './labels';

const VIEW_LABELS: Record<InboxView, string> = { open: 'Open', mine: 'Assigned to me', resolved: 'Resolved' };

const EMPTY: Record<InboxView, string> = {
  open: 'Nothing waiting. New handoffs appear here as soon as the assistant passes a conversation on.',
  mine: "You haven't picked up any open cases.",
  resolved: 'No resolved cases yet.',
};

export function InboxListPage() {
  const [params, setParams] = useSearchParams();
  const view: InboxView = INBOX_VIEWS.includes(params.get('view') as InboxView) ? (params.get('view') as InboxView) : 'open';
  const inbox = useInbox(view);
  const counts = inbox.data?.counts;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">HR inbox</h1>
        <p className="text-sm text-muted-foreground">
          Conversations the assistant handed to a person. Each has a summary, so you never need to ask the employee to repeat themselves.
        </p>
      </div>

      <div role="tablist" aria-label="Inbox views" className="flex flex-wrap gap-1 border-b">
        {INBOX_VIEWS.map((v) => {
          const count = v === 'open' ? counts?.open : v === 'mine' ? counts?.mine : undefined;
          return (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={v === view}
              onClick={() => setParams(v === 'open' ? {} : { view: v })}
              className={cn(
                '-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium',
                v === view ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {VIEW_LABELS[v]}
              {count !== undefined && <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{count}</span>}
            </button>
          );
        })}
        {!!counts?.urgent && view !== 'resolved' && (
          <Badge variant="destructive" className="ml-auto self-center">
            {counts.urgent} urgent
          </Badge>
        )}
      </div>

      {inbox.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : inbox.isError ? (
        <p className="text-sm text-destructive">{errorText(inbox.error)}</p>
      ) : inbox.data.items.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No cases</CardTitle>
            <CardDescription>{EMPTY[view]}</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <Card className="py-2">
          <CardContent className="px-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead className="w-[40%]">Summary</TableHead>
                  <TableHead>{view === 'resolved' ? 'Resolved' : 'Waiting'}</TableHead>
                  <TableHead>Assigned</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inbox.data.items.map((item) => (
                  <CaseRow key={item.id} item={item} resolved={view === 'resolved'} />
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function CaseRow({ item, resolved }: { item: EscalationListItem; resolved: boolean }) {
  return (
    <TableRow className={cn(item.priority === 'urgent' && !resolved && 'bg-destructive/5')}>
      <TableCell className="font-medium">
        <Link to={item.id} className="flex flex-wrap items-center gap-2 hover:underline">
          {item.priority === 'urgent' && !resolved && <Badge variant="destructive">Urgent</Badge>}
          {item.employee.name}
        </Link>
        {item.awaitingReply && !resolved && (
          <span className="mt-1 flex items-center gap-1 text-xs font-normal text-primary">
            <MessageCircle className="size-3" aria-hidden /> New message
          </span>
        )}
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap gap-1">
          <Badge variant={item.reason === 'handoff_sensitive' ? 'warning' : 'secondary'}>{REASON_LABELS[item.reason]}</Badge>
          {item.sensitiveCategory && <Badge variant="outline">{CATEGORY_LABELS[item.sensitiveCategory]}</Badge>}
        </div>
      </TableCell>
      <TableCell className="whitespace-normal text-sm">
        {item.summaryPreview ? (
          <span className="line-clamp-2">{item.summaryPreview}</span>
        ) : item.summaryStatus === 'pending' ? (
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Loader2 className="size-3 animate-spin" aria-hidden /> Writing summary…
          </span>
        ) : (
          <span className="text-muted-foreground">No summary</span>
        )}
      </TableCell>
      <TableCell className="text-sm tabular-nums" title={formatDateTime(item.createdAt)}>
        {resolved && item.resolvedAt ? formatDateTime(item.resolvedAt) : formatAgo(item.createdAt)}
      </TableCell>
      <TableCell className="text-sm">
        {item.assignee ? item.assignee.name : <span className="text-muted-foreground">{ESCALATION_STATUS_LABELS[item.status]}</span>}
      </TableCell>
    </TableRow>
  );
}
