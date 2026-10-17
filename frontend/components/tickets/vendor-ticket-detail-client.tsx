'use client';

import Link from 'next/link';
import { ArrowLeft, ExternalLink, FileBadge } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useVendorTicket } from '@/features/tickets/vendor/hooks/use-vendor-ticket';
import { TicketAuditHistory } from '@/components/tickets/ticket-audit-history';
import { TicketAttachmentList } from '@/components/tickets/ticket-attachment-list';
import { TicketLinkedItems } from '@/components/tickets/ticket-linked-items';
import { VendorTicketCloseButton } from '@/components/tickets/vendor-ticket-close-button';
import { TicketMessageThread } from '@/components/tickets/ticket-message-thread';
import { VendorTicketReplyForm } from '@/components/tickets/vendor-ticket-reply-form';
import { cn } from '@/lib/utils';
import {
  formatTicketDate,
  getTicketActorDisplay,
  type TicketDetailResponse,
} from '@/lib/tickets';

interface VendorTicketDetailClientProps {
  ticketId: string;
  initialTicket?: TicketDetailResponse;
}

function formatStatusLabel(status: string) {
  return status
    .toLowerCase()
    .split('_')
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

function statusTone(status: string) {
  const upper = status.toUpperCase();
  if (upper.includes('RESOLVED') || upper === 'CLOSED') {
    return {
      pill: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400',
      dot: 'bg-emerald-500',
    };
  }
  if (upper.includes('VENDOR')) {
    return {
      pill: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400',
      dot: 'bg-amber-500',
    };
  }
  if (upper.includes('AXIOM')) {
    return {
      pill: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-400',
      dot: 'bg-sky-500',
    };
  }
  if (upper === 'OPEN' || upper.includes('NEW')) {
    return {
      pill: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-400',
      dot: 'bg-blue-500',
    };
  }
  return {
    pill: 'border-border bg-muted text-muted-foreground',
    dot: 'bg-muted-foreground',
  };
}

function priorityValueTone(priority: string) {
  const upper = priority.toUpperCase();
  if (upper === 'HIGH' || upper === 'URGENT' || upper === 'CRITICAL') {
    return 'text-red-600 dark:text-red-400';
  }
  if (upper === 'MEDIUM' || upper === 'NORMAL') {
    return 'text-amber-600 dark:text-amber-400';
  }
  if (upper === 'LOW') {
    return 'text-sky-600 dark:text-sky-400';
  }
  return 'text-foreground';
}

/** Slim one-line card header — ax-label title, optional count/right slot. */
function PanelHeader({
  title,
  count,
  right,
}: {
  title: string;
  count?: number;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
      <div className="flex items-baseline gap-2">
        <p className="ax-label text-foreground">{title}</p>
        {count !== undefined && count > 0 ? (
          <span className="text-[11px] tabular-nums text-muted-foreground">{count}</span>
        ) : null}
      </div>
      {right}
    </div>
  );
}

export function VendorTicketDetailClient({
  ticketId,
  initialTicket,
}: VendorTicketDetailClientProps) {
  const { data: ticket, error, isPending } = useVendorTicket(ticketId, initialTicket);

  if (isPending && !ticket) {
    return (
      <p className="border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
        Loading ticket details…
      </p>
    );
  }

  if (!ticket) {
    return (
      <div className="space-y-3">
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link href="/vendor/tickets">
            <ArrowLeft className="size-3.5" />
            Tickets
          </Link>
        </Button>
        <p className="border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error instanceof Error ? error.message : 'Ticket not found.'}
        </p>
      </div>
    );
  }

  const tone = statusTone(ticket.status);
  const lifecycle = ticket.lifecycle_summary;
  const isOpenish =
    ticket.status === 'WAITING_ON_VENDOR' ||
    ticket.status === 'WAITING_ON_AXIOM' ||
    ticket.status === 'OPEN' ||
    ticket.status === 'NEW';

  const meta: { label: string; value: string; tone?: string; hint?: string }[] = [
    { label: 'Category', value: formatStatusLabel(ticket.category) },
    {
      label: 'Priority',
      value: formatStatusLabel(ticket.priority),
      tone: priorityValueTone(ticket.priority),
    },
    { label: 'Created', value: formatTicketDate(lifecycle.created_at) },
    {
      label: 'Updated',
      value: formatTicketDate(lifecycle.last_updated_at ?? lifecycle.updated_at),
    },
  ];
  if (lifecycle.closed_at) {
    meta.push({
      label: 'Closed',
      value: formatTicketDate(lifecycle.closed_at),
      tone: 'text-emerald-600 dark:text-emerald-400',
      hint: `by ${getTicketActorDisplay(lifecycle.closed_by)}`,
    });
  }
  if (lifecycle.reopened_at) {
    meta.push({
      label: 'Reopened',
      value: formatTicketDate(lifecycle.reopened_at),
      tone: 'text-blue-600 dark:text-blue-400',
      hint: `by ${getTicketActorDisplay(lifecycle.reopened_by)}`,
    });
  }

  return (
    <div className="space-y-3 -mt-4 md:-mt-6">
      {/* Single slim header row — ← Back | ticket # · subject | status | actions */}
      <div className="sticky top-0 z-20 -mx-4 pb-2 pt-5 md:pt-8 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-6 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="-ml-2 gap-1.5">
            <Link href="/vendor/tickets">
              <ArrowLeft className="size-3.5" />
              Tickets
            </Link>
          </Button>
          <div className="hidden h-5 w-px bg-border sm:block" />
          <span className="hidden shrink-0 font-mono text-xs text-muted-foreground sm:inline">
            {ticket.ticket_number}
          </span>
          <span className="truncate font-semibold text-foreground" title={ticket.subject}>
            {ticket.subject}
          </span>
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 border px-2 py-0.5 text-[10px] font-medium',
              tone.pill,
            )}
          >
            <span className={cn('inline-block size-1.5', tone.dot)} />
            {formatStatusLabel(ticket.status)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ticket.linked_invoice_id && (
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <Link href={`/vendor/invoice-status/${encodeURIComponent(ticket.linked_invoice_id)}`}>
                <ExternalLink className="size-3.5" />
                Linked invoice
              </Link>
            </Button>
          )}
          {ticket.linked_compliance_document_id && (
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <Link href="/vendor/compliance-documents">
                <FileBadge className="size-3.5" />
                Compliance doc
              </Link>
            </Button>
          )}
          {isOpenish && (
            <VendorTicketCloseButton
              ticketId={ticket.ticket_id}
              ticketStatus={ticket.status}
              variant="button"
            />
          )}
        </div>
      </div>

      {/* Meta strip — category, priority, lifecycle dates (no big panels) */}
      <div className="flex flex-wrap items-stretch border border-border bg-card">
        {meta.map((cell) => (
          <div
            key={cell.label}
            className="flex min-w-0 items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0"
            title={cell.hint ? `${cell.label} ${cell.value} ${cell.hint}` : undefined}
          >
            <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              {cell.label}
            </span>
            <span
              className={cn('truncate text-sm font-bold tabular-nums', cell.tone ?? 'text-foreground')}
            >
              {cell.value}
            </span>
          </div>
        ))}
      </div>

      {/* Reopen strip for closed/resolved tickets */}
      {(ticket.status === 'CLOSED' || ticket.status === 'RESOLVED') && (
        <div className="border border-amber-200 bg-amber-50/60 px-3 py-2 dark:border-amber-900/40 dark:bg-amber-950/20">
          <VendorTicketCloseButton
            ticketId={ticket.ticket_id}
            ticketStatus={ticket.status}
            variant="inline"
          />
        </div>
      )}

      {/* Main grid */}
      <div className="flex flex-col items-start gap-3 xl:flex-row">
        <div className="flex w-full min-w-0 flex-1 flex-col space-y-3">
          {/* Message thread */}
          <Card className="overflow-hidden p-0">
            <PanelHeader
              title="Message thread"
              count={ticket.messages.length}
              right={
                <span className="inline-flex items-center gap-1.5 border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-400">
                  <span className="size-1.5 bg-sky-500" />
                  Shared with Axiom
                </span>
              }
            />
            <div className="max-h-[60vh] overflow-y-auto p-3 xl:max-h-[70vh]">
              <TicketMessageThread
                ticketId={ticket.ticket_id}
                messages={ticket.messages}
                showInternalLabels={false}
                viewerType="VENDOR"
                basePath="/api/vendor"
              />
            </div>
          </Card>

          {/* Reply actions */}
          <Card className="overflow-hidden p-0">
            <PanelHeader title="Reply" />
            <div className="p-3">
              <VendorTicketReplyForm
                ticketId={ticket.ticket_id}
                ticketStatus={ticket.status}
              />
            </div>
          </Card>
        </div>

        {/* Sidebar */}
        <aside className="w-full shrink-0 space-y-3 xl:sticky xl:top-14 xl:w-96">
          {/* Linked items */}
          <Card className="overflow-hidden p-0">
            <PanelHeader title="Linked items" />
            <div className="p-3">
              <TicketLinkedItems
                ticket={ticket}
                getInvoiceHref={(link) =>
                  `/vendor/invoice-status/${encodeURIComponent(link.entity_id)}`
                }
              />
            </div>
          </Card>

          {/* Attachments */}
          <Card className="overflow-hidden p-0">
            <PanelHeader title="Attachments" count={ticket.attachments.length} />
            <div className="p-3">
              <TicketAttachmentList
                ticketId={ticket.ticket_id}
                attachments={ticket.attachments}
                basePath="/api/vendor"
                showHeading={false}
              />
            </div>
          </Card>

          {/* Audit history */}
          <Card className="overflow-hidden p-0">
            <PanelHeader title="Audit history" count={ticket.events.length} />
            <div className="max-h-[28rem] overflow-y-auto p-3 xl:max-h-[calc(100vh-16rem)]">
              <TicketAuditHistory events={ticket.events} />
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
