import { CheckCircle2, Clock3, FileWarning, Repeat2, XCircle } from 'lucide-react';

type InvoiceLifecycleEvent = {
  event_type: string;
  title: string;
  detail?: string | null;
  event_at: string;
  is_internal_only?: boolean;
};

type TimelineRenderEvent = {
  event_type: string;
  title: string;
  detail?: string | null;
  event_at: string;
  is_internal_only?: boolean;
};

interface InvoiceLifecycleTimelineProps {
  events: InvoiceLifecycleEvent[];
  audience: 'axiom' | 'vendor';
}

function formatEventDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getEventDisplayKey(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getEventTimestamp(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return Number.MAX_SAFE_INTEGER;
  }
  return date.getTime();
}

function getAxiomEventSortRank(eventType: string) {
  switch (eventType) {
    case 'INVOICE_APPROVED':
      return 70;
    case 'QB_BILL_CREATED':
      return 80;
    default:
      return 999;
  }
}

function getEventIcon(eventType: string) {
  switch (eventType) {
    case 'INVOICE_REJECTED':
      return XCircle;
    case 'INVOICE_VALIDATION_ISSUES_FOUND':
    case 'INVOICE_CORRECTION_REQUESTED':
      return FileWarning;
    case 'INVOICE_RESUBMITTED':
      return Repeat2;
    case 'PAYMENT_POSTED':
      return Clock3;
    default:
      return CheckCircle2;
  }
}

export function InvoiceLifecycleTimeline({
  events,
  audience,
}: InvoiceLifecycleTimelineProps) {
  const renderEvents: TimelineRenderEvent[] =
    audience === 'axiom'
      ? [...events]
          .sort((left, right) => {
            const leftDisplayKey = getEventDisplayKey(left.event_at);
            const rightDisplayKey = getEventDisplayKey(right.event_at);

            if (leftDisplayKey === rightDisplayKey) {
              return getAxiomEventSortRank(left.event_type) - getAxiomEventSortRank(right.event_type);
            }

            return getEventTimestamp(left.event_at) - getEventTimestamp(right.event_at);
          })
          .reduce<TimelineRenderEvent[]>((acc, event) => {
          const previous = acc[acc.length - 1];
          const shouldMerge =
            previous &&
            previous.event_type === 'INVOICE_APPROVED' &&
            event.event_type === 'QB_BILL_CREATED' &&
            getEventDisplayKey(previous.event_at) === getEventDisplayKey(event.event_at);

          if (shouldMerge) {
            previous.title = 'Invoice approved and QuickBooks bill created';
            previous.detail =
              'Axiom approved the invoice and created the consolidated QuickBooks bill in the same workflow step.';
            return acc;
          }

          acc.push({ ...event });
          return acc;
        }, [])
      : events;

  if (renderEvents.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/30 px-4 py-6 text-sm text-muted-foreground">
        No lifecycle events are available yet.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {renderEvents.map((event, index) => {
        const Icon = getEventIcon(event.event_type);
        const isLast = index === renderEvents.length - 1;

        return (
          <div key={`${event.event_type}-${event.event_at}-${index}`} className="flex gap-4">
            <div className="flex w-10 shrink-0 flex-col items-center">
              <div
                className={`flex size-10 items-center justify-center rounded-full border ${
                  event.is_internal_only
                    ? 'border-slate-300 bg-slate-100 text-slate-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                }`}
              >
                <Icon className="size-4" />
              </div>
              {!isLast ? <div className="mt-2 h-full w-px bg-border" /> : null}
            </div>
            <div className="min-w-0 flex-1 rounded-2xl border border-border bg-card/40 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-foreground">{event.title}</p>
                {audience === 'axiom' && event.is_internal_only ? (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.12em] text-slate-600">
                    Internal
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-xs uppercase tracking-[0.18em] text-muted-foreground">
                {formatEventDate(event.event_at)}
              </p>
              {event.detail ? (
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{event.detail}</p>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
