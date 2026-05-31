import {
  formatTicketDate,
  getTicketActorDisplay,
  type TicketDetailResponse,
} from '@/lib/tickets';

interface TicketLifecycleSummaryProps {
  ticket: TicketDetailResponse;
}

export function TicketLifecycleSummary({ ticket }: TicketLifecycleSummaryProps) {
  const lifecycle = ticket.lifecycle_summary;
  const items = [
    {
      label: 'Created',
      value: formatTicketDate(lifecycle.created_at),
      note: null,
      timestamp: new Date(lifecycle.created_at).getTime(),
    },
    {
      label: 'Last Updated',
      value: formatTicketDate(lifecycle.last_updated_at ?? lifecycle.updated_at),
      note: null,
      timestamp: new Date(lifecycle.last_updated_at ?? lifecycle.updated_at).getTime(),
    },

    lifecycle.closed_at
      ? {
          label: 'Closed',
          value: formatTicketDate(lifecycle.closed_at),
          note: `Closed by ${getTicketActorDisplay(lifecycle.closed_by)}`,
          timestamp: new Date(lifecycle.closed_at).getTime(),
        }
      : null,
    lifecycle.reopened_at
      ? {
          label: 'Reopened',
          value: formatTicketDate(lifecycle.reopened_at),
          note: `Reopened by ${getTicketActorDisplay(lifecycle.reopened_by)}`,
          timestamp: new Date(lifecycle.reopened_at).getTime(),
        }
      : null,
  ].filter(Boolean) as Array<{
    label: string;
    value: string;
    note: string | null;
    timestamp: number;
  }>;
  const lifecycleTransitions = items
    .filter((item) => item.label === 'Closed' || item.label === 'Reopened')
    .sort((a, b) => a.timestamp - b.timestamp);
  const latestTransitionLabel =
    lifecycleTransitions.length > 0
      ? lifecycleTransitions[lifecycleTransitions.length - 1]?.label ?? null
      : null;

  return (
    <div className="space-y-3">
      {lifecycleTransitions.length > 0 ? (
        <div className="rounded-xl border bg-muted/20 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Lifecycle Flow
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {lifecycleTransitions.map((item, index) => (
              <div key={`${item.label}-${item.value}`} className="flex items-center gap-2">
                <div
                  className={`rounded-lg border px-3 py-2 ${
                    item.label === latestTransitionLabel
                      ? 'border-primary/40 bg-primary/5'
                      : 'bg-background'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">{item.label}</p>
                    {item.label === latestTransitionLabel ? (
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                        Latest
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-sm text-foreground">{item.value}</p>
                  {item.note ? (
                    <p className="mt-1 text-xs text-muted-foreground">{item.note}</p>
                  ) : null}
                </div>
                {index < lifecycleTransitions.length - 1 ? (
                  <span className="text-sm font-semibold text-muted-foreground" aria-hidden="true">
                    →
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-3">
        {items
          .filter((item) => item.label === 'Created' || item.label === 'Last Updated')
          .map((item) => (
        <div key={item.label} className="min-w-[130px] flex-1 rounded-xl border bg-muted/30 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {item.label}
          </p>
          <div className="mt-1.5 flex items-center">
            <p className="text-sm font-medium text-foreground">{item.value}</p>
          </div>
          {item.note ? <p className="mt-1.5 text-xs text-muted-foreground">{item.note}</p> : null}
        </div>
        ))}
      </div>
    </div>
  );
}
