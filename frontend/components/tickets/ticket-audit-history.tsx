import {
  formatTicketDate,
  getTicketActorLabel,
  type TicketEventResponse,
} from '@/lib/tickets';
import { 
  MessageSquare, 
  CheckCircle2, 
  RotateCcw, 
  AlertCircle, 
  Activity, 
  History,
  ArrowRight
} from 'lucide-react';

interface TicketAuditHistoryProps {
  events: TicketEventResponse[];
}

interface DisplayAuditEvent {
  event: TicketEventResponse;
  transition: string | null;
  relatedEvent: TicketEventResponse | null;
}

export function TicketAuditHistory({ events }: TicketAuditHistoryProps) {
  const displayEvents = buildDisplayEvents(events);

  if (events.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed py-10 px-6 text-center text-muted-foreground">
        <History className="mb-3 h-10 w-10 opacity-20" />
        <p className="text-sm font-medium">No audit history recorded yet.</p>
        <p className="mt-1 text-xs text-muted-foreground/70">Actions taken on this ticket will appear here.</p>
      </div>
    );
  }

  return (
    <div className="space-y-0 px-2 py-4">
      {displayEvents.map(({ event, transition, relatedEvent }, index) => {
        const isLast = index === displayEvents.length - 1;
        const Icon = getEventIcon(event);
        
        return (
          <div key={event.event_id} className="group relative flex gap-x-4 pb-6 last:pb-0">
            {/* Timeline line */}
            <div
              className={`absolute bottom-0 left-[15px] top-8 w-px bg-border ${isLast ? "hidden" : "block"}`}
              aria-hidden="true"
            />
            
            {/* Timeline icon */}
            <div className={`relative mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border shadow-sm transition-colors ${getEventIconColors(event)}`}>
              <Icon className="h-4 w-4" />
            </div>

            {/* Content */}
            <div className="flex min-w-0 flex-1 flex-col pt-1.5">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <p className="text-sm text-foreground">
                  {formatDisplaySummaryRich(event)}
                </p>
                <div className="whitespace-nowrap text-xs text-muted-foreground">
                  {formatTicketDate(event.created_at)}
                </div>
              </div>
              
              {transition && (
                <div className="mt-2.5 flex w-fit items-center gap-2 rounded-md border border-border/60 bg-muted/30 px-3 py-2 shadow-sm">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {relatedEvent && isMessageActivityEvent(event) ? 'Also Updated Status' : 'Status Changed'}
                  </span>
                  <div className="flex items-center gap-2 text-xs font-medium">
                    <StatusBadge status={getEventStatusValue((relatedEvent || event).old_value)} />
                    <ArrowRight className="h-3 w-3 text-muted-foreground" />
                    <StatusBadge status={getEventStatusValue((relatedEvent || event).new_value)} />
                  </div>
                </div>
              )}
              
              {shouldShowActorMeta(event) && (
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Action taken by <span className={`font-medium ${getEventActorColor(event)}`}>{formatEventActor(event)}</span>
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function StatusBadge({ status }: { status: string | null }) {
  if (!status) return null;
  return (
    <span className="inline-flex items-center rounded-full border border-border/50 bg-secondary/50 px-2 py-0.5 text-[11px] font-medium text-secondary-foreground">
      {formatStatus(status)}
    </span>
  );
}

function formatDisplaySummaryRich(event: TicketEventResponse) {
  const actor = formatEventActor(event);
  const actorColor = getEventActorColor(event);
  
  if (isMessageActivityEvent(event)) {
    const summaryText = event.summary || event.event_type.replaceAll('_', ' ');

    let actionLabel = 'added a message';
    if (summaryText.toLowerCase().includes('repl')) actionLabel = 'replied';
    else if (summaryText.toLowerCase().includes('note')) actionLabel = 'added a note';

    return (
      <span>
        <span className={`font-medium ${actorColor}`}>{actor}</span>
        <span className="ml-1 text-muted-foreground">{actionLabel}</span>
      </span>
    );
  }

  if (event.event_type === 'REOPENED') {
    return (
      <span>
        <span className={`font-medium ${actorColor}`}>{actor}</span>
        <span className="ml-1 text-muted-foreground">reopened the ticket</span>
      </span>
    );
  }

  if (event.event_type === 'CLOSED') {
    if (event.metadata?.reason === 'AUTO_CLOSE') {
      return (
        <span>
          <span className="font-medium text-slate-600 dark:text-slate-400">System</span>
          <span className="ml-1 text-muted-foreground">auto-closed the ticket</span>
        </span>
      );
    }
    return (
      <span>
        <span className={`font-medium ${actorColor}`}>{actor}</span>
        <span className="ml-1 text-muted-foreground">closed the ticket</span>
      </span>
    );
  }
  
  if (event.event_type === 'AUTO_CLOSE_WARNING_SENT') {
    return <span className="text-muted-foreground">Auto-close reminder was sent</span>;
  }

  if (event.event_type === 'STATUS_CHANGED') {
    return (
      <span>
        <span className="font-medium text-foreground">Ticket status</span>
        <span className="ml-1 text-muted-foreground">was updated</span>
      </span>
    );
  }

  return <span className="text-foreground">{event.summary || event.event_type.replaceAll('_', ' ')}</span>;
}

function getEventActorColor(event: TicketEventResponse) {
  if (event.actor_user_type === 'VENDOR') {
    return 'text-emerald-700 dark:text-emerald-400';
  }
  if (event.actor_user_type === 'INTERNAL') {
    return 'text-blue-700 dark:text-blue-400';
  }
  if (event.actor_user_type === 'SYSTEM') {
    return 'text-slate-600 dark:text-slate-400';
  }
  return 'text-foreground';
}

function getEventIconColors(event: TicketEventResponse) {
  if (event.actor_user_type === 'VENDOR') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700 group-hover:border-emerald-300 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-400';
  }
  if (event.actor_user_type === 'INTERNAL') {
    return 'border-blue-200 bg-blue-50 text-blue-700 group-hover:border-blue-300 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-400';
  }
  if (event.actor_user_type === 'SYSTEM') {
    return 'border-slate-200 bg-slate-50 text-slate-500 group-hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400';
  }
  return 'border-border bg-background text-muted-foreground group-hover:border-primary/50 group-hover:text-foreground';
}

function getEventIcon(event: TicketEventResponse) {
  if (isMessageActivityEvent(event)) {
    return MessageSquare;
  }
  if (event.event_type === 'CLOSED') {
    return CheckCircle2;
  }
  if (event.event_type === 'REOPENED') {
    return RotateCcw;
  }
  if (event.event_type === 'AUTO_CLOSE_WARNING_SENT') {
    return AlertCircle;
  }
  if (event.event_type === 'STATUS_CHANGED') {
    return Activity;
  }
  return History;
}

function formatEventActor(event: TicketEventResponse) {
  const actorType = getTicketActorLabel(event.actor_user_type);
  if (event.actor_display_name && event.actor_display_name.trim().length > 0) {
    return `${event.actor_display_name} (${actorType})`;
  }
  return actorType;
}

function shouldShowActorMeta(event: TicketEventResponse) {
  return (
    event.event_type !== 'CLOSED' &&
    event.event_type !== 'REOPENED' &&
    !isMessageActivityEvent(event)
  );
}

function formatEventTransition(event: TicketEventResponse) {
  const oldStatus = getEventStatusValue(event.old_value);
  const newStatus = getEventStatusValue(event.new_value);

  if (!oldStatus || !newStatus) {
    return null;
  }

  return `${formatStatus(oldStatus)} -> ${formatStatus(newStatus)}`;
}



function buildDisplayEvents(events: TicketEventResponse[]): DisplayAuditEvent[] {
  const result: DisplayAuditEvent[] = [];
  const consumed = new Set<string>();

  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (consumed.has(event.event_id)) {
      continue;
    }

    if (event.event_type === 'STATUS_CHANGED') {
      const activityPair = findActivityPair(events, index);
      if (activityPair) {
        consumed.add(event.event_id);
        consumed.add(activityPair.event_id);
        result.push({
          event: activityPair,
          transition: formatEventTransition(event),
          relatedEvent: event,
        });
        continue;
      }

      const lifecyclePair = findLifecyclePair(events, index);
      if (lifecyclePair) {
        consumed.add(event.event_id);
        consumed.add(lifecyclePair.event_id);
        result.push({
          event: lifecyclePair,
          transition: formatEventTransition(event),
          relatedEvent: event,
        });
        continue;
      }
    }

    if (isMessageActivityEvent(event)) {
      const statusPair = findStatusPair(events, index);
      if (statusPair) {
        consumed.add(event.event_id);
        consumed.add(statusPair.event_id);
        result.push({
          event,
          transition: formatEventTransition(statusPair),
          relatedEvent: statusPair,
        });
        continue;
      }
    }

    if (event.event_type === 'CLOSED' || event.event_type === 'REOPENED') {
      const statusPair = findStatusPair(events, index);
      if (statusPair) {
        consumed.add(event.event_id);
        consumed.add(statusPair.event_id);
        result.push({
          event,
          transition: formatEventTransition(statusPair),
          relatedEvent: statusPair,
        });
        continue;
      }
    }

    consumed.add(event.event_id);
    result.push({
      event,
      transition: event.event_type === 'STATUS_CHANGED' ? formatEventTransition(event) : null,
      relatedEvent: null,
    });
  }

  return result;
}

function findLifecyclePair(events: TicketEventResponse[], index: number) {
  const event = events[index];
  const neighbors = [events[index - 1], events[index + 1]].filter(Boolean) as TicketEventResponse[];

  return (
    neighbors.find(
      (candidate) =>
        (candidate.event_type === 'CLOSED' || candidate.event_type === 'REOPENED') &&
        candidate.actor_user_id === event.actor_user_id &&
        candidate.actor_user_type === event.actor_user_type &&
        candidate.created_at === event.created_at
    ) ?? null
  );
}

function findActivityPair(events: TicketEventResponse[], index: number) {
  const event = events[index];
  const neighbors = [events[index - 1], events[index + 1]].filter(Boolean) as TicketEventResponse[];

  return (
    neighbors.find(
      (candidate) =>
        isMessageActivityEvent(candidate) &&
        candidate.actor_user_id === event.actor_user_id &&
        candidate.actor_user_type === event.actor_user_type &&
        candidate.created_at === event.created_at
    ) ?? null
  );
}

function findStatusPair(events: TicketEventResponse[], index: number) {
  const event = events[index];
  const neighbors = [events[index - 1], events[index + 1]].filter(Boolean) as TicketEventResponse[];

  return (
    neighbors.find(
      (candidate) =>
        candidate.event_type === 'STATUS_CHANGED' &&
        candidate.actor_user_id === event.actor_user_id &&
        candidate.actor_user_type === event.actor_user_type &&
        candidate.created_at === event.created_at
    ) ?? null
  );
}

function isMessageActivityEvent(event: TicketEventResponse) {
  const normalizedSummary = event.summary?.trim().toLowerCase() ?? '';
  const normalizedType = event.event_type.trim().toLowerCase();

  return (
    normalizedSummary.includes('reply added') ||
    normalizedSummary.includes('note added') ||
    normalizedSummary.includes('message added') ||
    normalizedType.includes('reply') ||
    normalizedType.includes('note') ||
    normalizedType.includes('message')
  );
}

function getEventStatusValue(value: TicketEventResponse['old_value']) {
  return value && typeof value === 'object' && 'status' in value && typeof value.status === 'string'
    ? value.status
    : null;
}

function formatStatus(status: string) {
  return status
    .split('_')
    .map((part) => `${part.charAt(0)}${part.slice(1).toLowerCase()}`)
    .join(' ');
}
