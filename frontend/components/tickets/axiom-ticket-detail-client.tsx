'use client';

import Link from 'next/link';
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  RotateCcw,
  Sparkles,
  Tag,
} from 'lucide-react';
import {
  formatTicketDate,
  getTicketActorDisplay,
} from '@/lib/tickets';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useAxiomTicket } from '@/features/tickets/axiom/hooks/use-axiom-ticket';
import { TicketAuditHistory } from '@/components/tickets/ticket-audit-history';
import { AxiomTicketMessageForms } from '@/components/tickets/axiom-ticket-message-forms';
import { AxiomTicketUpdateForm } from '@/components/tickets/axiom-ticket-update-form';
import { TicketAttachmentList } from '@/components/tickets/ticket-attachment-list';
import { TicketLinkedItems } from '@/components/tickets/ticket-linked-items';
import { TicketMessageThread } from '@/components/tickets/ticket-message-thread';
import { type TicketDetailResponse } from '@/lib/tickets';

interface AxiomTicketDetailClientProps {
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
  if (upper.includes('AXIOM')) {
    return {
      pill: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400',
      dot: 'bg-amber-500',
    };
  }
  if (upper.includes('VENDOR')) {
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

export function AxiomTicketDetailClient({
  ticketId,
  initialTicket,
}: AxiomTicketDetailClientProps) {
  const { data: ticket, error, isPending } = useAxiomTicket(
    ticketId,
    initialTicket,
  );

  if (isPending && !ticket) {
    return (
      <Card className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
        <Sparkles className="size-4 animate-pulse text-primary" />
        Loading ticket details...
      </Card>
    );
  }

  if (!ticket) {
    return (
      <div className="space-y-4">
        <Button asChild variant="ghost" size="sm" className="gap-1.5">
          <Link href="/axiom/tickets">
            <ArrowLeft className="size-3.5" />
            Inbox
          </Link>
        </Button>
        <Card className="border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
          {error instanceof Error ? error.message : 'Ticket not found.'}
        </Card>
      </div>
    );
  }

  const tone = statusTone(ticket.status);
  const vendorName = ticket.vendor_name || ticket.vendor_id;

  return (
    <div className="space-y-3">
      {/* Single slim header: back link · subject · chips, meta line below */}
      <div className="flex flex-col gap-3 border-b border-border pb-2.5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Link
              href="/axiom/tickets"
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              Inbox
            </Link>
            <span className="h-4 w-px bg-border" aria-hidden="true" />
            <h1 className="ax-display max-w-[34rem] truncate text-lg text-foreground">
              {ticket.subject}
            </h1>
            <span
              className={`inline-flex shrink-0 items-center border px-2.5 py-0.5 text-[11px] font-medium ${tone.pill}`}
            >
              {formatStatusLabel(ticket.status)}
            </span>
            <span className="inline-flex items-center gap-1.5 border border-border bg-background px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              <Tag className="size-3" />
              {formatStatusLabel(ticket.category)}
            </span>
            <span
              className={`inline-flex items-center border px-2.5 py-0.5 text-[11px] font-medium ${priorityTone(ticket.priority)}`}
            >
              {formatStatusLabel(ticket.priority)}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Building2 className="size-3.5 text-muted-foreground/70" />
              <span className="font-semibold text-foreground">{vendorName}</span>
            </span>
            <span className="text-muted-foreground/30">·</span>
            <span className="font-mono">{ticket.ticket_number}</span>
            <span className="text-muted-foreground/30">·</span>
            <LifecycleChips ticket={ticket} />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="shrink-0">
          <AxiomTicketUpdateForm ticket={ticket} />
        </div>
      </div>

      {/* Main grid */}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {/* Conversation — thread + docked composer in one surface */}
          <Card className="flex flex-col overflow-hidden p-0 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-3 py-2">
              <div className="flex items-baseline gap-2">
                <p className="ax-label text-foreground">Message thread</p>
                {ticket.messages.length > 0 && (
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    {ticket.messages.length}
                  </span>
                )}
              </div>
              <div className="hidden items-center gap-1.5 sm:flex">
                <span className="inline-flex items-center border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-400">
                  Public reply
                </span>
                <span className="inline-flex items-center border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400">
                  Internal note
                </span>
              </div>
            </div>
            <div className="max-h-[52vh] flex-1 overflow-y-auto p-4 xl:max-h-[60vh]">
              <TicketMessageThread
                ticketId={ticket.ticket_id}
                messages={ticket.messages}
                showInternalLabels
                viewerType="AXIOM_USER"
                basePath="/api/axiom"
              />
            </div>
            {/* Docked composer */}
            <div className="border-t border-border bg-muted/20 px-4 py-3">
              <AxiomTicketMessageForms ticketId={ticket.ticket_id} />
            </div>
          </Card>
        </div>

        {/* Sidebar */}
        <aside className="space-y-4 lg:col-span-1">
          {/* Linked items */}
          <Card className="overflow-hidden p-0 shadow-sm">
            <div className="border-b border-border/60 bg-muted/30 px-3 py-2">
              <p className="ax-label text-foreground">Linked items</p>
            </div>
            <div className="p-3">
              <TicketLinkedItems ticket={ticket} />
            </div>
          </Card>

          {/* Attachments */}
          <Card className="overflow-hidden p-0 shadow-sm">
            <div className="flex items-baseline justify-between gap-3 border-b border-border/60 bg-muted/30 px-3 py-2">
              <p className="ax-label text-foreground">Attachments</p>
              {ticket.attachments.length > 0 && (
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {ticket.attachments.length}
                </span>
              )}
            </div>
            <div className="p-3">
              <TicketAttachmentList
                ticketId={ticket.ticket_id}
                attachments={ticket.attachments}
                basePath="/api/axiom"
                showHeading={false}
              />
            </div>
          </Card>

          {/* Audit history */}
          <Card className="overflow-hidden p-0 shadow-sm">
            <div className="flex items-baseline justify-between gap-3 border-b border-border/60 bg-muted/30 px-3 py-2">
              <p className="ax-label text-foreground">Audit history</p>
              {ticket.events.length > 0 && (
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {ticket.events.length}
                </span>
              )}
            </div>
            <div className="max-h-[28rem] overflow-y-auto p-3 xl:max-h-[calc(100vh-16rem)]">
              <TicketAuditHistory events={ticket.events} />
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function LifecycleChips({ ticket }: { ticket: TicketDetailResponse }) {
  const lifecycle = ticket.lifecycle_summary;
  const chips: {
    label: string;
    value: string;
    note: string | null;
    icon: React.ReactNode;
    tone: string;
  }[] = [
    {
      label: 'Created',
      value: formatTicketDate(lifecycle.created_at),
      note: null,
      icon: <CalendarPlus className="size-3" />,
      tone: 'text-muted-foreground',
    },
    {
      label: 'Updated',
      value: formatTicketDate(
        lifecycle.last_updated_at ?? lifecycle.updated_at,
      ),
      note: null,
      icon: <CalendarClock className="size-3" />,
      tone: 'text-muted-foreground',
    },
  ];

  if (lifecycle.closed_at) {
    chips.push({
      label: 'Closed',
      value: formatTicketDate(lifecycle.closed_at),
      note: `by ${getTicketActorDisplay(lifecycle.closed_by)}`,
      icon: <CheckCircle2 className="size-3 text-emerald-500" />,
      tone: 'text-emerald-700 dark:text-emerald-400',
    });
  }
  if (lifecycle.reopened_at) {
    chips.push({
      label: 'Reopened',
      value: formatTicketDate(lifecycle.reopened_at),
      note: `by ${getTicketActorDisplay(lifecycle.reopened_by)}`,
      icon: <RotateCcw className="size-3 text-blue-500" />,
      tone: 'text-blue-700 dark:text-blue-400',
    });
  }

  return (
    <>
      {chips.map((chip) => (
        <span
          key={chip.label}
          title={chip.note ? `${chip.label} ${chip.value} ${chip.note}` : undefined}
          className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
        >
          {chip.icon}
          <span className="font-medium text-foreground/70">{chip.label}</span>
          <span className={`tabular-nums ${chip.tone}`}>{chip.value}</span>
        </span>
      ))}
    </>
  );
}
