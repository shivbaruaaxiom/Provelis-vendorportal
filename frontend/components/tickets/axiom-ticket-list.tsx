'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Building2,
  ChevronRight,
  Filter,
  Hash,
  Inbox,
  Paperclip,
  Tag,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import {
  areInboxFiltersEqual,
  persistInboxFilters,
  readPersistedInboxFilters,
} from '@/features/tickets/shared/inbox-filter-persistence';
import { useAxiomTickets } from '@/features/tickets/axiom/hooks/use-axiom-tickets';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  AxiomTicketInboxFilters,
  type InboxFilter,
} from '@/components/tickets/axiom-ticket-inbox-filters';
import { TicketLinkedItems } from '@/components/tickets/ticket-linked-items';
import { formatTicketDate, type TicketListItem, type TicketStatus } from '@/lib/tickets';

const FILTER_ORDER: InboxFilter[] = [
  'waiting-on-axiom',
  'waiting-on-vendor',
  'open',
  'resolved',
  'closed',
  'all',
];

const FILTER_LABELS: Record<InboxFilter, string> = {
  'waiting-on-axiom': 'Waiting on Axiom',
  'waiting-on-vendor': 'Waiting on Vendor',
  open: 'Open / New',
  resolved: 'Resolved',
  closed: 'Closed',
  all: 'All tickets',
};

const DEFAULT_FILTERS: InboxFilter[] = ['waiting-on-axiom'];
const FILTER_PERSISTENCE_KEY = 'axiom-ticket-inbox-filters';

function normalizeFilters(filters: string | undefined, legacyFilter: string | undefined): InboxFilter[] {
  const rawValues = (filters ?? legacyFilter ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  if (rawValues.length === 0) {
    return DEFAULT_FILTERS;
  }

  const normalized = rawValues.filter((value): value is InboxFilter =>
    FILTER_ORDER.includes(value as InboxFilter)
  );

  return normalized.length > 0 ? Array.from(new Set(normalized)) : DEFAULT_FILTERS;
}

function matchesSingleFilter(ticket: TicketListItem, filter: InboxFilter) {
  switch (filter) {
    case 'waiting-on-axiom':
      return ticket.status === 'WAITING_ON_AXIOM';
    case 'waiting-on-vendor':
      return ticket.status === 'WAITING_ON_VENDOR';
    case 'open':
      return ticket.status === 'NEW' || ticket.status === 'OPEN';
    case 'resolved':
      return ticket.status === 'RESOLVED';
    case 'closed':
      return ticket.status === 'CLOSED';
    case 'all':
      return true;
    default:
      return false;
  }
}

function matchesFilters(ticket: TicketListItem, filters: InboxFilter[]) {
  return filters.some((filter) => matchesSingleFilter(ticket, filter));
}

function getFilterCounts(tickets: TicketListItem[]) {
  return FILTER_ORDER.reduce<Record<InboxFilter, number>>(
    (counts, filter) => {
      counts[filter] = tickets.filter((ticket) => matchesSingleFilter(ticket, filter)).length;
      return counts;
    },
    {
      'waiting-on-axiom': 0,
      'waiting-on-vendor': 0,
      open: 0,
      resolved: 0,
      closed: 0,
      all: tickets.length,
    }
  );
}

function getFilterEmptyState(filters: InboxFilter[]) {
  if (filters.length === 1) {
    switch (filters[0]) {
      case 'waiting-on-axiom':
        return 'No tickets are currently waiting on Axiom.';
      case 'waiting-on-vendor':
        return 'No tickets are currently waiting on the vendor.';
      case 'open':
        return 'No new or open tickets were found.';
      case 'resolved':
        return 'No resolved tickets were found.';
      case 'closed':
        return 'No closed tickets were found.';
      case 'all':
        return 'No tickets found.';
      default:
        return 'No tickets found.';
    }
  }

  return 'No tickets match the selected filters.';
}

function getStatusTone(status: TicketStatus) {
  switch (status) {
    case 'WAITING_ON_AXIOM':
      return {
        pill: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200',
        dot: 'bg-blue-500',
      };
    case 'WAITING_ON_VENDOR':
      return {
        pill: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200',
        dot: 'bg-amber-500',
      };
    case 'CLOSED':
      return {
        pill: 'border-border bg-muted text-muted-foreground',
        dot: 'bg-muted-foreground',
      };
    case 'RESOLVED':
      return {
        pill: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200',
        dot: 'bg-emerald-500',
      };
    case 'NEW':
    case 'OPEN':
    default:
      return {
        pill: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900/60 dark:bg-violet-950/40 dark:text-violet-200',
        dot: 'bg-violet-500',
      };
  }
}

function formatStatusLabel(status: string) {
  return status
    .toLowerCase()
    .split('_')
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

function priorityTone(priority: string) {
  const upper = priority.toUpperCase();
  if (upper === 'HIGH' || upper === 'URGENT' || upper === 'CRITICAL') {
    return 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400';
  }
  if (upper === 'MEDIUM' || upper === 'NORMAL') {
    return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400';
  }
  if (upper === 'LOW') {
    return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-400';
  }
  return 'border-border bg-muted text-muted-foreground';
}

function getInitials(name: string | null | undefined) {
  if (!name) return '?';
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'
  );
}

function vendorPalette(name: string | null | undefined) {
  const palettes = [
    'bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
    'bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
    'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
    'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300',
    'bg-teal-100 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300',
  ];
  const key = name ?? 'unknown';
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return palettes[hash % palettes.length];
}

function formatRelativeTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  const diffWeek = Math.floor(diffDay / 7);
  if (diffWeek < 4) return `${diffWeek}w ago`;
  const diffMonth = Math.floor(diffDay / 30);
  if (diffMonth < 12) return `${diffMonth}mo ago`;
  return `${Math.floor(diffDay / 365)}y ago`;
}

export interface AxiomTicketListProps {
  initialTickets?: TicketListItem[];
  error?: string | null;
}

export function AxiomTicketList({ initialTickets, error = null }: AxiomTicketListProps) {
  const searchParams = useSearchParams();
  const filtersParam = searchParams.get('filters');
  const filterParam = searchParams.get('filter');
  const [persistedFilters, setPersistedFilters] = useState<InboxFilter[]>(DEFAULT_FILTERS);
  const [hasLoadedPersistedFilters, setHasLoadedPersistedFilters] = useState(false);
  const { data: tickets = [], error: queryError, isPending } = useAxiomTickets(initialTickets);
  const resolvedError =
    queryError instanceof Error ? queryError.message : error;
  const hasExplicitFilters = Boolean(filtersParam || filterParam);

  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  useEffect(() => {
    if (!hasExplicitFilters) {
      setPersistedFilters(
        readPersistedInboxFilters(FILTER_PERSISTENCE_KEY, DEFAULT_FILTERS, FILTER_ORDER)
      );
    }
    setHasLoadedPersistedFilters(true);
  }, [hasExplicitFilters]);

  const activeFilters = useMemo(
    () =>
      hasExplicitFilters
        ? normalizeFilters(filtersParam ?? undefined, filterParam ?? undefined)
        : persistedFilters,
    [hasExplicitFilters, filtersParam, filterParam, persistedFilters]
  );

  useEffect(() => {
    if (!hasExplicitFilters && !hasLoadedPersistedFilters) {
      return;
    }
    persistInboxFilters(FILTER_PERSISTENCE_KEY, activeFilters);
    if (!areInboxFiltersEqual(persistedFilters, activeFilters)) {
      setPersistedFilters(activeFilters);
    }
  }, [activeFilters, hasExplicitFilters, hasLoadedPersistedFilters, persistedFilters]);

  const counts = getFilterCounts(tickets);
  const filteredTickets = tickets
    .filter((ticket) => matchesFilters(ticket, activeFilters))
    .sort((a, b) => {
      const dateA = new Date(a.updated_at).getTime();
      const dateB = new Date(b.updated_at).getTime();
      return sortOrder === 'desc' ? dateB - dateA : dateA - dateB;
    });

  return (
    <>
      {/* Filter bar */}
      <Card className="overflow-hidden p-0">
        <div className="flex flex-col gap-3 border-b border-border/60 bg-muted/30 px-5 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Filter className="size-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">
                Inbox filters
              </p>
              <p className="text-[11px] text-muted-foreground">
                Focus on actionable tickets, then switch filters for follow-ups
              </p>
            </div>
          </div>
          <AxiomTicketInboxFilters
            options={FILTER_ORDER.map((filter) => ({
              value: filter,
              label: FILTER_LABELS[filter],
              count: counts[filter],
            }))}
            selectedFilters={activeFilters}
            persistenceKey={FILTER_PERSISTENCE_KEY}
            onFiltersChange={setPersistedFilters}
          />
        </div>
      </Card>

      {/* Body */}
      <div className="space-y-3">
        {!resolvedError && isPending && tickets.length === 0 && (
          <Card className="p-6 text-sm text-muted-foreground">
            Loading ticket inbox...
          </Card>
        )}
        {resolvedError && (
          <Card className="border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            {resolvedError}
          </Card>
        )}
        {!resolvedError && !isPending && filteredTickets.length === 0 && (
          <Card className="flex flex-col items-center justify-center py-12 text-center">
            <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-muted">
              <Inbox className="size-5 text-muted-foreground/60" />
            </div>
            <p className="text-sm font-medium text-foreground">
              {getFilterEmptyState(activeFilters)}
            </p>
          </Card>
        )}

        {/* Results meta row */}
        {!resolvedError && filteredTickets.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">Showing</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {activeFilters.map((filter) => (
                  <Badge
                    key={filter}
                    variant="secondary"
                    className="px-2 py-0.5 text-[11px] font-medium"
                  >
                    {FILTER_LABELS[filter]}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-3 text-muted-foreground">
              <span className="tabular-nums">
                <span className="font-semibold text-foreground">
                  {filteredTickets.length}
                </span>{' '}
                of {tickets.length} tickets
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))
                }
                className="flex h-7 items-center gap-1.5 px-2.5 text-xs"
                title={
                  sortOrder === 'desc'
                    ? 'Sorted: Newest first — click for oldest first'
                    : 'Sorted: Oldest first — click for newest first'
                }
              >
                Updated
                {sortOrder === 'desc' ? (
                  <ArrowDown className="size-3.5" />
                ) : (
                  <ArrowUp className="size-3.5" />
                )}
              </Button>
            </div>
          </div>
        )}

        {/* Ticket rows */}
        {filteredTickets.map((ticket) => {
          const tone = getStatusTone(ticket.status);
          const vendorName = ticket.vendor_name || ticket.vendor_id;
          const relative = formatRelativeTime(ticket.updated_at);

          return (
            <Link
              key={ticket.ticket_id}
              href={`/axiom/tickets/${ticket.ticket_id}`}
              className="group block"
            >
              <Card className="overflow-hidden p-0 transition-all hover:border-primary/30 hover:shadow-sm">
                <div className="flex items-start gap-3 p-4 sm:p-5">
                  {/* Vendor avatar */}
                  <div
                    className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-xs font-semibold ${vendorPalette(vendorName)}`}
                    aria-hidden
                  >
                    {getInitials(vendorName)}
                  </div>

                  {/* Primary info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="truncate text-[15px] font-semibold text-foreground">
                        {ticket.subject}
                      </p>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${tone.pill}`}
                      >
                        <span
                          className={`inline-block size-1.5 rounded-full ${tone.dot}`}
                        />
                        {formatStatusLabel(ticket.status)}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                        <Tag className="size-2.5" />
                        {formatStatusLabel(ticket.category)}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${priorityTone(ticket.priority)}`}
                      >
                        {formatStatusLabel(ticket.priority)}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1 font-medium text-foreground/80">
                        <Building2 className="size-3" />
                        {vendorName}
                      </span>
                      <span className="text-muted-foreground/40">·</span>
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Hash className="size-3" />
                        {ticket.ticket_number}
                      </span>
                      {ticket.attachment_count > 0 && (
                        <>
                          <span className="text-muted-foreground/40">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Paperclip className="size-3" />
                            {ticket.attachment_count}
                          </span>
                        </>
                      )}
                    </div>

                    <TicketLinkedItems
                      ticket={ticket}
                      className="mt-1 text-xs text-muted-foreground"
                    />
                  </div>

                  {/* Right side: updated date + chevron */}
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span
                      className="text-[11px] font-medium tabular-nums text-foreground/70"
                      title={formatTicketDate(ticket.updated_at)}
                    >
                      {relative ?? formatTicketDate(ticket.updated_at)}
                    </span>
                    <span className="text-[10px] text-muted-foreground/60">
                      updated
                    </span>
                    <ChevronRight className="mt-1 size-4 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                  </div>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>
    </>
  );
}
