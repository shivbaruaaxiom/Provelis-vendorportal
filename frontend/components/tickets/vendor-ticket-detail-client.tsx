'use client';

import Link from 'next/link';
import {
  ArrowLeft,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileBadge,
  History,
  MessagesSquare,
  Paperclip,
  Reply,
  RotateCcw,
  Sparkles,
  Tag,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useVendorTicket } from '@/features/tickets/vendor/hooks/use-vendor-ticket';
import { TicketAuditHistory } from '@/components/tickets/ticket-audit-history';
import { TicketAttachmentList } from '@/components/tickets/ticket-attachment-list';
import { TicketLinkedItems } from '@/components/tickets/ticket-linked-items';
import { VendorTicketCloseButton } from '@/components/tickets/vendor-ticket-close-button';
import { TicketMessageThread } from '@/components/tickets/ticket-message-thread';
import { VendorTicketReplyForm } from '@/components/tickets/vendor-ticket-reply-form';
import {
  formatTicketDate,
  getTicketActorDisplay,
  type TicketDetailResponse,
} from '@/lib/tickets';

interface VendorTicketDetailClientProps {
  ticketId: string;
  initialTicket?: TicketDetailResponse;
}

function getSubjectInitial(subject: string | null | undefined) {
  if (!subject) return '?';
  return (
    subject
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'
  );
}

function subjectPalette(subject: string | null | undefined) {
  const palettes = [
    'bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
    'bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
    'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
    'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300',
    'bg-teal-100 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300',
  ];
  const key = subject ?? 'unknown';
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return palettes[hash % palettes.length];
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
      pill: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-400',
      dot: 'bg-violet-500',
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

export function VendorTicketDetailClient({
  ticketId,
  initialTicket,
}: VendorTicketDetailClientProps) {
  const { data: ticket, error, isPending } = useVendorTicket(ticketId, initialTicket);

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
          <Link href="/vendor/tickets">
            <ArrowLeft className="size-3.5" />
            Tickets
          </Link>
        </Button>
        <Card className="border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
          {error instanceof Error ? error.message : 'Ticket not found.'}
        </Card>
      </div>
    );
  }

  const tone = statusTone(ticket.status);

  return (
    <div className="space-y-6">
      {/* Header / breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" size="sm" className="gap-1.5">
          <Link href="/vendor/tickets">
            <ArrowLeft className="size-3.5" />
            Tickets
          </Link>
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          {ticket.linked_invoice_id && (
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <Link
                href={`/vendor/invoice-status/${encodeURIComponent(ticket.linked_invoice_id)}`}
              >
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
          {(ticket.status === 'WAITING_ON_VENDOR' ||
            ticket.status === 'WAITING_ON_AXIOM' ||
            ticket.status === 'OPEN' ||
            ticket.status === 'NEW') && (
            <VendorTicketCloseButton
              ticketId={ticket.ticket_id}
              ticketStatus={ticket.status}
              variant="button"
            />
          )}
        </div>
      </div>

      {/* Hero — compact identity strip with optional reopen footer */}
      <Card className="overflow-hidden p-0">
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start gap-4">
            <div
              className={`flex size-11 shrink-0 items-center justify-center rounded-2xl text-sm font-semibold ${subjectPalette(ticket.subject)}`}
              aria-hidden
            >
              {getSubjectInitial(ticket.subject)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="inline-flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.24em] text-muted-foreground">
                <span className="font-mono">{ticket.ticket_number}</span>
                <span className="text-muted-foreground/40">·</span>
                <span>Support ticket</span>
              </p>
              <h1 className="mt-0.5 text-lg font-semibold leading-snug text-foreground sm:text-xl">
                {ticket.subject}
              </h1>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${tone.pill}`}
                >
                  <span className={`inline-block size-1.5 rounded-full ${tone.dot}`} />
                  {formatStatusLabel(ticket.status)}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  <Tag className="size-3" />
                  {formatStatusLabel(ticket.category)}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${priorityTone(ticket.priority)}`}
                >
                  Priority · {formatStatusLabel(ticket.priority)}
                </span>
                <span className="mx-0.5 hidden h-3.5 w-px bg-border sm:inline-block" />
                <LifecycleChips ticket={ticket} />
              </div>
            </div>
          </div>
        </div>

        {/* Inline reopen footer — same card, soft amber strip */}
        {(ticket.status === 'CLOSED' || ticket.status === 'RESOLVED') && (
          <div className="border-t border-amber-200/60 bg-amber-50/50 px-4 py-3 dark:border-amber-900/40 dark:bg-amber-950/20 sm:px-5">
            <VendorTicketCloseButton
              ticketId={ticket.ticket_id}
              ticketStatus={ticket.status}
              variant="inline"
            />
          </div>
        )}
      </Card>

      {/* Main grid */}
      <div className="flex flex-col items-start gap-6 xl:flex-row">
        <div className="flex w-full min-w-0 flex-1 flex-col space-y-6">
          {/* Message thread */}
          <Card className="overflow-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-5 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <MessagesSquare className="size-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Message thread
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Conversation between your team and Axiom
                  </p>
                </div>
                {ticket.messages.length > 0 && (
                  <span className="ml-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                    {ticket.messages.length}
                  </span>
                )}
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-400">
                <span className="size-1.5 rounded-full bg-sky-500" />
                Shared with Axiom
              </span>
            </div>
            <div className="max-h-[60vh] overflow-y-auto p-5 xl:max-h-[70vh]">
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
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-5 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Reply className="size-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Reply actions
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Send a reply or attach supporting files
                  </p>
                </div>
              </div>
            </div>
            <div className="p-5">
              <VendorTicketReplyForm
                ticketId={ticket.ticket_id}
                ticketStatus={ticket.status}
              />
            </div>
          </Card>
        </div>

        {/* Sidebar */}
        <aside className="w-full shrink-0 space-y-6 xl:sticky xl:top-6 xl:w-96">
          {/* Linked items */}
          <Card className="overflow-hidden p-0">
            <div className="flex items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-5 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <ClipboardList className="size-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Linked items
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Invoices and records referenced
                  </p>
                </div>
              </div>
            </div>
            <div className="p-5">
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
            <div className="flex items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-5 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Paperclip className="size-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Attachments
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Files linked to this ticket
                  </p>
                </div>
              </div>
              {ticket.attachments.length > 0 && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {ticket.attachments.length}
                </span>
              )}
            </div>
            <div className="p-5">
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
            <div className="flex items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-5 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <History className="size-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Audit history
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Key lifecycle events for this ticket
                  </p>
                </div>
              </div>
              {ticket.events.length > 0 && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {ticket.events.length}
                </span>
              )}
            </div>
            <div className="max-h-[28rem] overflow-y-auto p-5 xl:max-h-[calc(100vh-16rem)]">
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
      icon: <RotateCcw className="size-3 text-violet-500" />,
      tone: 'text-violet-700 dark:text-violet-400',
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
