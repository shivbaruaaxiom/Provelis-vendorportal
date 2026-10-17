'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  areInboxFiltersEqual,
  persistInboxFilters,
  readPersistedInboxFilters,
} from '@/features/tickets/shared/inbox-filter-persistence';
import { useVendorTickets } from '@/features/tickets/vendor/hooks/use-vendor-tickets';
import {
  AxiomTicketInboxFilters,
  type InboxFilter,
} from '@/components/tickets/axiom-ticket-inbox-filters';
import { TicketLinkedItems } from '@/components/tickets/ticket-linked-items';
import { cn } from '@/lib/utils';
import { formatTicketDate, type TicketListItem, type TicketStatus } from '@/lib/tickets';

const FILTER_ORDER: InboxFilter[] = [
  'waiting-on-vendor',
  'waiting-on-axiom',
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

const DEFAULT_FILTERS: InboxFilter[] = ['waiting-on-vendor'];
const FILTER_PERSISTENCE_KEY = 'vendor-ticket-inbox-filters';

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
      case 'waiting-on-vendor':
        return 'No tickets are currently waiting on your response.';
      case 'waiting-on-axiom':
        return 'No tickets are currently waiting on Axiom.';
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
    case 'WAITING_ON_VENDOR':
      return {
        pill: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200',
        dot: 'bg-amber-500',
      };
    case 'WAITING_ON_AXIOM':
      return {
        pill: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200',
        dot: 'bg-blue-500',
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
        pill: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200',
        dot: 'bg-blue-500',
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

export interface VendorTicketListProps {
  initialTickets?: TicketListItem[];
  error?: string | null;
  /** Rendered inline in the toolbar (e.g. the "Raise new ticket" dialog trigger). */
  headerAction?: ReactNode;
}

export function VendorTicketList({ initialTickets, error = null, headerAction }: VendorTicketListProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const filtersParam = searchParams.get('filters');
  const filterParam = searchParams.get('filter');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [persistedFilters, setPersistedFilters] = useState<InboxFilter[]>(DEFAULT_FILTERS);
  const [hasLoadedPersistedFilters, setHasLoadedPersistedFilters] = useState(false);
  const { data: tickets = [], error: queryError, isPending } = useVendorTickets(initialTickets);
  const resolvedError =
    queryError instanceof Error ? queryError.message : error;
  const hasExplicitFilters = Boolean(filtersParam || filterParam);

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
    <div className="space-y-3">
      {/* Toolbar: filters + count + create — one line, no icon tile or eyebrow stack */}
      <div className="flex flex-col gap-2 border border-border bg-card p-2 lg:flex-row lg:items-center lg:justify-between">
        <AxiomTicketInboxFilters
          options={FILTER_ORDER.map((filter) => ({
            value: filter,
            label: FILTER_LABELS[filter],
            count: counts[filter],
          }))}
          selectedFilters={activeFilters}
          defaultFilter="waiting-on-vendor"
          persistenceKey={FILTER_PERSISTENCE_KEY}
          onFiltersChange={setPersistedFilters}
        />
        <div className="flex shrink-0 items-center gap-3">
          <span className="text-xs tabular-nums text-muted-foreground">
            <span className="font-semibold text-foreground">{filteredTickets.length}</span> of{' '}
            {tickets.length}
          </span>
          {headerAction}
        </div>
      </div>

      {/* States */}
      {!resolvedError && isPending && tickets.length === 0 && (
        <p className="border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
          Loading tickets…
        </p>
      )}
      {resolvedError && (
        <p className="border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {resolvedError}
        </p>
      )}
      {!resolvedError && !isPending && filteredTickets.length === 0 && (
        <p className="border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
          {getFilterEmptyState(activeFilters)}
        </p>
      )}

      {/* Dense table — no subject monograms, every fact its own column */}
      {!resolvedError && filteredTickets.length > 0 && (
        <div className="overflow-hidden border border-border">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40">
                <tr className="text-left">
                  <th className="ax-label px-3 py-2">Ticket</th>
                  <th className="ax-label px-3 py-2">Subject</th>
                  <th className="ax-label px-3 py-2">Status</th>
                  <th className="ax-label px-3 py-2">Category</th>
                  <th className="ax-label px-3 py-2">Priority</th>
                  <th className="ax-label px-3 py-2 text-right">Files</th>
                  <th className="ax-label px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                      className="ax-label ml-auto inline-flex items-center gap-1 text-foreground transition-colors hover:text-foreground"
                      title={
                        sortOrder === 'desc'
                          ? 'Newest first — click for oldest first'
                          : 'Oldest first — click for newest first'
                      }
                    >
                      Updated
                      {sortOrder === 'desc' ? (
                        <ArrowDown className="size-3" />
                      ) : (
                        <ArrowUp className="size-3" />
                      )}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredTickets.map((ticket) => {
                  const tone = getStatusTone(ticket.status);
                  const relative = formatRelativeTime(ticket.updated_at);
                  const detailHref = `/vendor/tickets/${ticket.ticket_id}`;

                  return (
                    <tr
                      key={ticket.ticket_id}
                      onClick={() => router.push(detailHref)}
                      className="cursor-pointer transition-colors hover:bg-muted/40"
                    >
                      <td className="whitespace-nowrap px-3 py-2">
                        <Link
                          href={detailHref}
                          onClick={(e) => e.stopPropagation()}
                          className="font-mono text-xs font-medium text-primary hover:underline"
                        >
                          {ticket.ticket_number}
                        </Link>
                      </td>
                      <td className="max-w-[22rem] px-3 py-2">
                        <p className="truncate font-medium text-foreground" title={ticket.subject}>
                          {ticket.subject}
                        </p>
                        <TicketLinkedItems
                          ticket={ticket}
                          className="mt-0.5 text-[11px] text-muted-foreground"
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 border px-2 py-0.5 text-[10px] font-medium',
                            tone.pill,
                          )}
                        >
                          <span className={cn('inline-block size-1.5', tone.dot)} />
                          {formatStatusLabel(ticket.status)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                        {formatStatusLabel(ticket.category)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span
                          className={cn(
                            'inline-flex items-center border px-2 py-0.5 text-[10px] font-medium',
                            priorityTone(ticket.priority),
                          )}
                        >
                          {formatStatusLabel(ticket.priority)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">
                        {ticket.attachment_count > 0 ? ticket.attachment_count : '—'}
                      </td>
                      <td
                        className="whitespace-nowrap px-3 py-2 text-right text-[11px] tabular-nums text-muted-foreground"
                        title={formatTicketDate(ticket.updated_at)}
                      >
                        {relative ?? formatTicketDate(ticket.updated_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
