import Link from 'next/link';
import {
  ArrowRight,
  Bell,
  CalendarClock,
  ChevronRight,
  CircleAlert,
  CircleDollarSign,
  FileText,
  Hash,
  Inbox,
  ReceiptText,
  Users,
  Wallet,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  formatInvoiceAmount,
  formatInvoiceStatusDate,
  formatVendorInvoiceStatus,
  loadVendorInvoiceStatuses,
} from '@/lib/vendor-invoices';
import { mapVendorInvoiceStatusTone } from '@/lib/vendor-invoice-status';
import {
  formatMoney,
  formatTicketCategory,
  formatTicketStatus,
  formatWorkspaceDateTime,
  loadVendorNotifications,
  loadVendorTickets,
  loadVendorWorkers,
} from '@/lib/vendor-workspace';

function formatRelativeTime(value: string | null | undefined) {
  if (!value) return null;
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

function invoiceStatusTone(status: string) {
  const tone = mapVendorInvoiceStatusTone(status);
  switch (tone) {
    case 'paid':
      return {
        pill: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400',
        dot: 'bg-emerald-500',
      };
    case 'approved':
      return {
        pill: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-400',
        dot: 'bg-sky-500',
      };
    case 'needs-action':
      return {
        pill: 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400',
        dot: 'bg-red-500',
      };
    case 'in-review':
      return {
        pill: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400',
        dot: 'bg-amber-500',
      };
    case 'pending':
      return {
        pill: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-400',
        dot: 'bg-violet-500',
      };
    default:
      return {
        pill: 'border-border bg-muted text-muted-foreground',
        dot: 'bg-muted-foreground',
      };
  }
}

function ticketStatusTone(status: string) {
  const upper = status.toUpperCase();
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
  if (upper === 'NEW' || upper === 'OPEN') {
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

function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  accent,
  href,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  accent?: string;
  href?: string;
}) {
  const content = (
    <Card
      className={`group relative overflow-hidden p-4 transition-all ${href ? 'cursor-pointer hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md' : ''}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
            {label}
          </p>
          <p className="mt-1 truncate text-2xl font-semibold tabular-nums text-foreground">
            {value}
          </p>
          {hint && (
            <p className="mt-1 truncate text-[11px] text-muted-foreground">
              {hint}
            </p>
          )}
        </div>
        <div
          className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${accent ?? 'bg-primary/10 text-primary'}`}
        >
          <Icon className="size-5" />
        </div>
      </div>
      {href && (
        <ChevronRight
          className="absolute bottom-3 right-3 size-3.5 text-muted-foreground/40 transition-all group-hover:translate-x-0.5 group-hover:text-foreground"
          aria-hidden
        />
      )}
    </Card>
  );
  if (href) {
    return (
      <Link href={href} className="block h-full">
        {content}
      </Link>
    );
  }
  return content;
}

export default async function VendorDashboardPage() {
  const [
    { invoices, error: invoiceError },
    { workers, error: workersError },
    { tickets, error: ticketsError },
    { notifications, error: notificationsError },
  ] = await Promise.all([
    loadVendorInvoiceStatuses(),
    loadVendorWorkers(),
    loadVendorTickets(),
    loadVendorNotifications(),
  ]);

  const latestInvoices = invoices.slice(0, 3);
  const draftInvoices = invoices.filter((invoice) => invoice.status === 'DRAFT');
  const openTickets = tickets.filter(
    (ticket) => !['RESOLVED', 'CLOSED'].includes(ticket.status),
  );
  const waitingOnYou = openTickets.filter(
    (t) => t.status === 'WAITING_ON_VENDOR',
  ).length;
  const awaitingPaymentStatuses = new Set([
    'APPROVED_AWAITING_CLIENT_PAYMENT',
    'PARTIALLY_PAYABLE',
    'PAYABLE',
    'SCHEDULED',
    'SENT_TO_QB',
    'QB_CREATED',
    'PARTIALLY_PAID',
  ]);
  const pendingPaymentInvoices = invoices.filter((invoice) =>
    awaitingPaymentStatuses.has(invoice.status),
  );
  const awaitingPaymentAmount = pendingPaymentInvoices.reduce(
    (sum, invoice) => sum + Number(invoice.amount ?? 0),
    0,
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">
            Vendor Dashboard
          </p>
          <h1 className="mt-2 text-3xl font-semibold text-foreground">
            Vendor billing and support overview
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Create invoices, track submitted billing, and stay on top of support
            activity without leaving the portal.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href="/vendor/create-invoice">Create Invoice</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/vendor/invoice-status">Review invoice status</Link>
          </Button>
        </div>
      </section>

      {/* Stats */}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Candidates"
          value={String(workers.length)}
          hint="View candidate directory"
          icon={Users}
          accent="bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-400"
          href="/vendor/workers"
        />
        <StatTile
          label="Draft invoices"
          value={String(draftInvoices.length)}
          hint={
            draftInvoices.length > 0
              ? 'Submit pending drafts'
              : 'No drafts in progress'
          }
          icon={Wallet}
          accent="bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
          href="/vendor/invoice-status"
        />
        <StatTile
          label="Approved · pending payment"
          value={formatMoney(awaitingPaymentAmount)}
          hint={`Across ${pendingPaymentInvoices.length} invoice${pendingPaymentInvoices.length === 1 ? '' : 's'}`}
          icon={CircleDollarSign}
          accent="bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
          href="/vendor/invoice-status"
        />
        <StatTile
          label="Tickets open"
          value={String(openTickets.length)}
          hint={
            waitingOnYou > 0
              ? `${waitingOnYou} waiting on you`
              : openTickets.length === 0
                ? 'All clear'
                : 'All waiting on Axiom'
          }
          icon={CircleAlert}
          accent={
            waitingOnYou > 0
              ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400'
              : 'bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-400'
          }
          href="/vendor/tickets"
        />
      </section>

      {/* Main two-column section */}
      <section className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        {/* Invoice timeline */}
        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-5 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <ReceiptText className="size-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Invoice timeline
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Latest invoice movement across submission, validation, and
                  payment
                </p>
              </div>
            </div>
            <Button variant="ghost" size="sm" asChild className="gap-1.5">
              <Link href="/vendor/invoice-status">
                View all
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </div>

          <div className="space-y-2 p-4">
            {invoiceError && (
              <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
                {invoiceError}
              </div>
            )}
            {!invoiceError && latestInvoices.length === 0 && (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/60 bg-muted/10 py-10 text-center">
                <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-muted">
                  <ReceiptText className="size-5 text-muted-foreground/60" />
                </div>
                <p className="text-sm font-medium text-foreground">
                  No invoices yet
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Submitted invoices will appear here.
                </p>
              </div>
            )}
            {!invoiceError &&
              latestInvoices.map((invoice) => {
                const tone = invoiceStatusTone(invoice.status);
                const relative = formatRelativeTime(invoice.submitted_at);
                return (
                  <Link
                    key={invoice.invoice_id}
                    href={`/vendor/invoice-status/${encodeURIComponent(invoice.invoice_id)}`}
                    className="group block"
                  >
                    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-card p-3.5 transition-all hover:border-primary/30 hover:shadow-sm">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/5 text-primary/70">
                        <FileText className="size-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {invoice.vendor_invoice_number}
                          </p>
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${tone.pill}`}
                          >
                            <span
                              className={`inline-block size-1.5 rounded-full ${tone.dot}`}
                            />
                            {formatVendorInvoiceStatus(invoice.status)}
                          </span>
                        </div>
                        <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <CalendarClock className="size-3" />
                          {invoice.period_label ?? 'No period'}
                        </p>
                        {invoice.note && (
                          <p className="mt-1 line-clamp-1 text-xs text-muted-foreground/80">
                            {invoice.note}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        <p className="text-sm font-semibold tabular-nums text-foreground">
                          {formatInvoiceAmount(invoice.amount)}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {relative ?? formatInvoiceStatusDate(invoice.submitted_at)}
                        </p>
                      </div>
                    </div>
                  </Link>
                );
              })}
          </div>
        </Card>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Open tickets */}
          <Card className="overflow-hidden p-0">
            <div className="flex items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-5 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Inbox className="size-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Open tickets
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {openTickets.length === 0
                      ? 'Nothing pending'
                      : `${openTickets.length} active`}
                  </p>
                </div>
              </div>
              <Button variant="ghost" size="sm" asChild className="gap-1.5 text-xs">
                <Link href="/vendor/tickets">
                  All
                  <ArrowRight className="size-3" />
                </Link>
              </Button>
            </div>
            <div className="max-h-[28rem] space-y-2 overflow-y-auto p-3">
              {ticketsError && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  {ticketsError}
                </div>
              )}
              {!ticketsError && openTickets.length === 0 && (
                <div className="flex flex-col items-center justify-center py-8 text-center">
                  <div className="mb-2 flex size-8 items-center justify-center rounded-full bg-muted">
                    <Inbox className="size-4 text-muted-foreground/60" />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    No open support items.
                  </p>
                </div>
              )}
              {openTickets.map((ticket) => {
                const tone = ticketStatusTone(ticket.status);
                const relative = formatRelativeTime(ticket.updated_at);
                return (
                  <Link
                    key={ticket.ticket_id}
                    href={`/vendor/tickets/${encodeURIComponent(ticket.ticket_id)}`}
                    className="group block"
                  >
                    <div className="rounded-xl border border-border/60 bg-card p-3 transition-all hover:border-primary/30 hover:shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <p className="line-clamp-2 text-[13px] font-semibold text-foreground">
                          {ticket.subject}
                        </p>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${tone.pill}`}
                        >
                          <span
                            className={`inline-block size-1 rounded-full ${tone.dot}`}
                          />
                          {formatTicketStatus(ticket.status)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Hash className="size-2.5" />
                          {ticket.ticket_number}
                        </span>
                        <span className="text-muted-foreground/40">·</span>
                        <span>{formatTicketCategory(ticket.category)}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground/70">
                        {relative
                          ? `Updated ${relative}`
                          : `Updated ${formatWorkspaceDateTime(ticket.updated_at)}`}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </Card>

          {/* Latest notifications */}
          <Card className="overflow-hidden p-0">
            <div className="flex items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-5 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Bell className="size-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Latest notifications
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Recent events worth checking
                  </p>
                </div>
              </div>
            </div>
            <div className="p-4">
              {notificationsError && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  {notificationsError}
                </div>
              )}
              {!notificationsError && notifications.length === 0 && (
                <div className="flex flex-col items-center justify-center py-6 text-center">
                  <div className="mb-2 flex size-8 items-center justify-center rounded-full bg-muted">
                    <Bell className="size-4 text-muted-foreground/60" />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    No notifications yet.
                  </p>
                </div>
              )}
              {notifications.length > 0 && (
                <ol className="relative space-y-4 border-l border-border/50 pl-4">
                  {notifications.slice(0, 3).map((notification) => {
                    const relative = formatRelativeTime(notification.created_at);
                    return (
                      <li
                        key={notification.notification_id}
                        className="relative"
                      >
                        <span
                          className="absolute -left-[1.30rem] top-1.5 size-2 rounded-full bg-primary ring-4 ring-background"
                          aria-hidden
                        />
                        <p className="text-[13px] font-semibold text-foreground">
                          {notification.title}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                          {notification.detail}
                        </p>
                        <p className="mt-1 text-[10px] uppercase tracking-widest text-muted-foreground/60">
                          {relative ??
                            formatWorkspaceDateTime(notification.created_at)}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </Card>

          {workersError && (
            <Card className="border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
              {workersError}
            </Card>
          )}
        </div>
      </section>
    </div>
  );
}
