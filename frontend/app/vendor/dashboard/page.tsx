import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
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
  loadVendorOnboarding,
  loadVendorTickets,
  loadVendorWorkers,
} from '@/lib/vendor-workspace';
import { GettingStartedChecklist } from '@/components/vendor/getting-started-checklist';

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
      return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400';
    case 'approved':
      return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-400';
    case 'needs-action':
      return 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400';
    case 'in-review':
      return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400';
    case 'pending':
      return 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-400';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

function ticketStatusTone(status: string) {
  const upper = status.toUpperCase();
  if (upper.includes('VENDOR')) {
    return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400';
  }
  if (upper.includes('AXIOM')) {
    return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-400';
  }
  if (upper === 'NEW' || upper === 'OPEN') {
    return 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-400';
  }
  return 'border-border bg-muted text-muted-foreground';
}

type StatTone = 'default' | 'amber' | 'emerald' | 'rose';

const STAT_VALUE_TONE: Record<StatTone, string> = {
  default: 'text-foreground',
  amber: 'text-amber-600 dark:text-amber-400',
  emerald: 'text-emerald-600 dark:text-emerald-400',
  rose: 'text-rose-600 dark:text-rose-400',
};

interface StatItem {
  label: string;
  value: string;
  hint?: string;
  tone?: StatTone;
  href?: string;
}

/** One-line KPI readout: label + value sit inline at body-text size, cells
 *  separated by hairlines. Numbers never get a panel of their own. */
function StatStrip({ items }: { items: StatItem[] }) {
  return (
    <div className="flex flex-wrap items-stretch border border-border bg-card">
      {items.map((item) => {
        const cellClass = cn(
          'flex items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0',
          item.href && 'transition-colors hover:bg-muted/40',
        );
        const content = (
          <>
            <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              {item.label}
            </span>
            <span
              className={cn(
                'text-sm font-bold tabular-nums',
                STAT_VALUE_TONE[item.tone ?? 'default'],
              )}
            >
              {item.value}
            </span>
            {item.hint ? (
              <span className="hidden text-[11px] text-muted-foreground lg:inline">
                {item.hint}
              </span>
            ) : null}
          </>
        );
        return item.href ? (
          <Link key={item.label} href={item.href} className={cellClass}>
            {content}
          </Link>
        ) : (
          <div key={item.label} className={cellClass}>
            {content}
          </div>
        );
      })}
    </div>
  );
}

/** Slim one-line panel header — no icon tiles, no description stacks. */
function PanelHeader({
  title,
  meta,
  href,
  action,
}: {
  title: string;
  meta?: string;
  href?: string;
  action?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-3 py-2">
      <div className="flex items-baseline gap-2">
        <p className="ax-label text-foreground">{title}</p>
        {meta ? <span className="text-[11px] text-muted-foreground">{meta}</span> : null}
      </div>
      {href && action ? (
        <Link
          href={href}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
        >
          {action}
          <ArrowRight className="size-3" />
        </Link>
      ) : null}
    </div>
  );
}

export default async function VendorDashboardPage() {
  const [
    { invoices, error: invoiceError },
    { workers, error: workersError },
    { tickets, error: ticketsError },
    { notifications, error: notificationsError },
    { onboarding },
  ] = await Promise.all([
    loadVendorInvoiceStatuses(),
    loadVendorWorkers(),
    loadVendorTickets(),
    loadVendorNotifications(),
    loadVendorOnboarding(),
  ]);

  const showOnboarding = !onboarding.dismissed && !onboarding.all_complete;

  const latestInvoices = invoices.slice(0, 6);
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
    <div className="space-y-3">
      {/* KPI strip + quick actions on one line */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatStrip
          items={[
            {
              label: 'Candidates',
              value: String(workers.length),
              href: '/vendor/workers',
            },
            {
              label: 'Drafts',
              value: String(draftInvoices.length),
              tone: draftInvoices.length > 0 ? 'amber' : 'default',
              href: '/vendor/invoice-status',
            },
            {
              label: 'Pending payment',
              value: formatMoney(awaitingPaymentAmount),
              hint: `${pendingPaymentInvoices.length} invoice${pendingPaymentInvoices.length === 1 ? '' : 's'}`,
              tone: 'emerald',
              href: '/vendor/invoice-status',
            },
            {
              label: 'Tickets open',
              value: String(openTickets.length),
              hint:
                waitingOnYou > 0
                  ? `${waitingOnYou} waiting on you`
                  : openTickets.length === 0
                    ? 'all clear'
                    : 'waiting on Axiom',
              tone: waitingOnYou > 0 ? 'rose' : 'default',
              href: '/vendor/tickets',
            },
          ]}
        />
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link href="/vendor/create-invoice">Create Invoice</Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/vendor/invoice-status">Invoice status</Link>
          </Button>
        </div>
      </div>

      {/* Getting started checklist */}
      {showOnboarding ? (
        <section>
          <GettingStartedChecklist onboarding={onboarding} />
        </section>
      ) : null}

      {/* Main two-column section */}
      <section className="grid items-start gap-3 xl:grid-cols-[1.4fr_1fr]">
        {/* Left Column: Recent invoices & Latest notifications */}
        <div className="space-y-3">
          {/* Recent invoices — dense table, not card-per-invoice */}
          <Card className="overflow-hidden p-0">
            <PanelHeader
              title="Recent invoices"
              href="/vendor/invoice-status"
              action="View all"
            />
            {invoiceError ? (
              <p className="px-3 py-3 text-sm text-destructive">{invoiceError}</p>
            ) : latestInvoices.length === 0 ? (
              <p className="px-3 py-3 text-sm text-muted-foreground">
                <span className="font-medium text-foreground">No invoices yet.</span> Submitted
                invoices will appear here.
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-left">
                    <th className="ax-label px-3 py-2">Invoice</th>
                    <th className="ax-label px-3 py-2">Status</th>
                    <th className="ax-label px-3 py-2">Period</th>
                    <th className="ax-label px-3 py-2 text-right">Amount</th>
                    <th className="ax-label px-3 py-2 text-right">Submitted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {latestInvoices.map((invoice) => {
                    const relative = formatRelativeTime(invoice.submitted_at);
                    return (
                      <tr key={invoice.invoice_id} className="transition-colors hover:bg-muted/40">
                        <td className="px-3 py-2">
                          <Link
                            href={`/vendor/invoice-status/${encodeURIComponent(invoice.invoice_id)}`}
                            className="font-mono font-medium text-primary hover:underline"
                            title={invoice.note ?? undefined}
                          >
                            {invoice.vendor_invoice_number}
                          </Link>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <span
                            className={`inline-flex items-center border px-2 py-0.5 text-[10px] font-medium ${invoiceStatusTone(invoice.status)}`}
                          >
                            {formatVendorInvoiceStatus(invoice.status)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                          {invoice.period_label ?? '—'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-foreground">
                          {formatInvoiceAmount(invoice.amount)}
                        </td>
                        <td
                          className="whitespace-nowrap px-3 py-2 text-right text-xs text-muted-foreground"
                          title={formatInvoiceStatusDate(invoice.submitted_at)}
                        >
                          {relative ?? formatInvoiceStatusDate(invoice.submitted_at)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>

          {/* Latest notifications */}
          <Card className="overflow-hidden p-0">
            <PanelHeader title="Latest notifications" href="/vendor/notifications" action="All" />
            {notificationsError ? (
              <p className="px-3 py-3 text-sm text-destructive">{notificationsError}</p>
            ) : notifications.length === 0 ? (
              <p className="px-3 py-3 text-sm text-muted-foreground">No notifications yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {notifications.slice(0, 4).map((notification) => {
                  const relative = formatRelativeTime(notification.created_at);
                  return (
                    <li key={notification.notification_id} className="px-3 py-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate text-[13px] font-medium text-foreground">
                          {notification.title}
                        </p>
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          {relative ?? formatWorkspaceDateTime(notification.created_at)}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                        {notification.detail}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-3">
          {/* Open tickets — compact divided rows, not card-per-ticket */}
          <Card className="overflow-hidden p-0">
            <PanelHeader
              title="Open tickets"
              meta={openTickets.length === 0 ? undefined : `${openTickets.length} active`}
              href="/vendor/tickets"
              action="All"
            />
            {ticketsError ? (
              <p className="px-3 py-3 text-sm text-destructive">{ticketsError}</p>
            ) : openTickets.length === 0 ? (
              <p className="px-3 py-3 text-sm text-muted-foreground">No open support items.</p>
            ) : (
              <div className="max-h-[24rem] overflow-y-auto">
                <ul className="divide-y divide-border">
                  {openTickets.map((ticket) => {
                    const relative = formatRelativeTime(ticket.updated_at);
                    return (
                      <li key={ticket.ticket_id}>
                        <Link
                          href={`/vendor/tickets/${encodeURIComponent(ticket.ticket_id)}`}
                          className="block px-3 py-2 transition-colors hover:bg-muted/40"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[13px] font-medium text-foreground">
                              {ticket.subject}
                            </span>
                            <span
                              className={`inline-flex shrink-0 items-center border px-1.5 py-0.5 text-[10px] font-medium ${ticketStatusTone(ticket.status)}`}
                            >
                              {formatTicketStatus(ticket.status)}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                            <span className="font-mono">{ticket.ticket_number}</span>
                            {' · '}
                            {formatTicketCategory(ticket.category)}
                            {' · '}
                            {relative ?? formatWorkspaceDateTime(ticket.updated_at)}
                          </p>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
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
