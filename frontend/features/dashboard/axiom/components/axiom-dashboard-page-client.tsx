'use client';

import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Inbox,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useAxiomDashboard } from '@/features/dashboard/axiom/hooks/use-axiom-dashboard';
import {
  type DashboardActivityItem,
  type DashboardCategoryBucket,
  type DashboardComplianceMetrics,
  type DashboardInvoiceMetrics,
  type DashboardQbEntityState,
  type DashboardQuickbooksMetrics,
  type DashboardTicketMetrics,
  type DashboardTrendPoint,
  type DashboardVendorMetrics,
} from '@/features/dashboard/axiom/types';

type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

// Value text colour per tone — used for the few numbers that signal attention.
// Everything else stays foreground/muted so the accent is never overused.
const TONE_VALUE: Record<Tone, string> = {
  neutral: 'text-foreground',
  primary: 'text-foreground',
  success: 'text-emerald-700 dark:text-emerald-300',
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-destructive',
};

const TONE_ICON: Record<Tone, string> = {
  neutral: 'text-muted-foreground',
  primary: 'text-primary',
  success: 'text-emerald-600 dark:text-emerald-400',
  warning: 'text-amber-600 dark:text-amber-400',
  danger: 'text-destructive',
};

const SYNC_BADGE: Record<string, { className: string }> = {
  SUCCESS: {
    className:
      'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
  },
  RUNNING: { className: 'bg-primary/10 text-primary border-primary/20' },
  IDLE: { className: 'bg-muted text-muted-foreground border-border' },
  FAILED: { className: 'bg-destructive/10 text-destructive border-destructive/20' },
};

function formatCurrency(value: string | number) {
  const numeric = typeof value === 'string' ? Number.parseFloat(value) : value;
  if (!Number.isFinite(numeric)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(numeric);
}

function formatNumber(value: number) {
  return new Intl.NumberFormat('en-US').format(value);
}

function formatDateTime(value: string | null) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatRelative(value: string | null) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  const diffMs = Date.now() - parsed.getTime();
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 14) return `${days}d ago`;
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function humanize(value: string) {
  return value
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function pctOf(part: number, total: number) {
  if (total <= 0) return '0%';
  return `${Math.round((part / total) * 100)}%`;
}

/* -------------------------------------------------------------------------- */
/* Primitives                                                                 */
/* -------------------------------------------------------------------------- */

/** One-line KPI readout: label + value sit inline at body-text size, cells
 *  separated by hairlines. Numbers never get a panel of their own. */
function KpiBar({
  items,
}: {
  items: { label: string; value: string; sub?: string; tone?: Tone; href?: string }[];
}) {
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
                TONE_VALUE[item.tone ?? 'neutral'],
              )}
            >
              {item.value}
            </span>
            {item.sub ? (
              <span className="hidden text-[11px] text-muted-foreground lg:inline">
                {item.sub}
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

/** Bordered section with a slim one-line header — no eyebrow + title stack. */
function Panel({
  title,
  meta,
  href,
  action,
  children,
}: {
  title: string;
  meta?: React.ReactNode;
  href?: string;
  action?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border border-border bg-card">
      <header className="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
        <div className="flex items-baseline gap-3">
          <h2 className="ax-label text-foreground">{title}</h2>
          {meta ? <span className="text-[11px] text-muted-foreground">{meta}</span> : null}
        </div>
        {href && action ? (
          <Link
            href={href}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
          >
            {action}
            <ArrowUpRight className="h-3 w-3" />
          </Link>
        ) : null}
      </header>
      {children}
    </section>
  );
}

/** Inline stat row inside a panel — same dense KV treatment as the page bar. */
function InlineStats({
  items,
}: {
  items: { label: string; value: string; sub?: string; tone?: Tone }[];
}) {
  return (
    <div className="flex flex-wrap border-b border-border">
      {items.map((item) => (
        <div
          key={item.label}
          className="flex items-baseline gap-2 border-r border-border px-3 py-1.5 last:border-r-0"
        >
          <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            {item.label}
          </span>
          <span
            className={cn('text-sm font-bold tabular-nums', TONE_VALUE[item.tone ?? 'neutral'])}
          >
            {item.value}
          </span>
          {item.sub ? (
            <span className="text-[11px] text-muted-foreground">{item.sub}</span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function ShareBar({ value, tone = 'primary' }: { value: number; tone?: Tone }) {
  const barClass =
    tone === 'success'
      ? 'bg-emerald-500'
      : tone === 'warning'
        ? 'bg-amber-500'
        : tone === 'danger'
          ? 'bg-destructive'
          : 'bg-primary';
  return (
    <div className="h-1 w-full min-w-12 overflow-hidden bg-muted">
      <div
        className={cn('h-full', barClass)}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

const TH = 'px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground';
const TD = 'px-3 py-1.5';

function Sparkline({ data, height = 28 }: { data: DashboardTrendPoint[]; height?: number }) {
  if (data.length === 0) return null;
  const width = 220;
  const max = Math.max(...data.map((p) => p.count), 1);
  const gap = 2;
  const barWidth = Math.max(2, (width - gap * (data.length - 1)) / data.length);
  const baseline = height - 1;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-7 w-full max-w-56"
      preserveAspectRatio="none"
      role="img"
      aria-label="Submission trend over the last 14 days"
    >
      {data.map((point, i) => {
        const h = point.count > 0 ? Math.max(2, (point.count / max) * (height - 4)) : 2;
        return (
          <rect
            key={point.date}
            x={i * (barWidth + gap)}
            y={baseline - h}
            width={barWidth}
            height={h}
            fill={point.count === 0 ? 'var(--muted)' : 'var(--primary)'}
          >
            <title>{`${point.date}: ${point.count}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/* Sections                                                                   */
/* -------------------------------------------------------------------------- */

function SummaryBar({
  vendors,
  invoices,
  tickets,
  compliance,
  quickbooks,
}: {
  vendors: DashboardVendorMetrics;
  invoices: DashboardInvoiceMetrics;
  tickets: DashboardTicketMetrics;
  compliance: DashboardComplianceMetrics;
  quickbooks: DashboardQuickbooksMetrics;
}) {
  const complianceAttention =
    compliance.missing_required + compliance.expired + compliance.expiring_in_30d;
  return (
    <KpiBar
      items={[
        {
          label: 'Vendors',
          value: formatNumber(vendors.active),
          sub:
            vendors.created_last_30d > 0
              ? `+${formatNumber(vendors.created_last_30d)} 30d`
              : undefined,
          href: '/axiom/vendors',
        },
        { label: 'Portal users', value: formatNumber(vendors.active_users) },
        {
          label: 'Pending review',
          value: formatNumber(invoices.pending_axiom_review),
          tone: invoices.pending_axiom_review > 0 ? 'warning' : 'neutral',
          href: '/axiom/invoice-review',
        },
        {
          label: 'Vendor action',
          value: formatNumber(invoices.needs_vendor_action),
          tone: invoices.needs_vendor_action > 0 ? 'warning' : 'neutral',
          href: '/axiom/invoice-review',
        },
        {
          label: 'Payable',
          value: formatCurrency(invoices.total_payable_amount),
          sub: `${formatNumber(invoices.payable)} invoices`,
        },
        {
          label: 'Open tickets',
          value: formatNumber(tickets.open),
          tone:
            tickets.urgent_open > 0
              ? 'danger'
              : tickets.waiting_on_axiom > 0
                ? 'warning'
                : 'neutral',
          sub:
            tickets.urgent_open > 0 ? `${formatNumber(tickets.urgent_open)} urgent` : undefined,
          href: '/axiom/tickets',
        },
        {
          label: 'Compliance',
          value: formatNumber(complianceAttention),
          tone:
            compliance.missing_required > 0 || compliance.expired > 0
              ? 'danger'
              : complianceAttention > 0
                ? 'warning'
                : 'success',
          sub: `${formatNumber(compliance.pending_review)} to review`,
        },
        {
          label: 'QB failed 24h',
          value: formatNumber(quickbooks.failed_last_24h),
          tone: quickbooks.failed_last_24h > 0 ? 'danger' : 'neutral',
          href: '/axiom/sync-monitor',
        },
      ]}
    />
  );
}

function InvoicesPanel({ metrics }: { metrics: DashboardInvoiceMetrics }) {
  const buckets = [...metrics.by_status].sort((a, b) => b.count - a.count);
  const bucketTotal = buckets.reduce((acc, b) => acc + b.count, 0);
  const submittedTotal = metrics.submission_trend.reduce((acc, p) => acc + p.count, 0);
  return (
    <Panel
      title="Invoice operations"
      href="/axiom/invoice-review"
      action="Review queue"
    >
      <InlineStats
        items={[
          {
            label: 'Pending review',
            value: formatNumber(metrics.pending_axiom_review),
            tone: metrics.pending_axiom_review > 0 ? 'warning' : 'neutral',
          },
          {
            label: 'Vendor action',
            value: formatNumber(metrics.needs_vendor_action),
            tone: metrics.needs_vendor_action > 0 ? 'warning' : 'neutral',
          },
          {
            label: 'Payable',
            value: formatNumber(metrics.payable),
            sub: formatCurrency(metrics.total_payable_amount),
          },
          {
            label: 'Paid · month',
            value: formatNumber(metrics.paid_this_month),
            sub: formatCurrency(metrics.total_paid_this_month),
            tone: 'success',
          },
        ]}
      />
      {buckets.length === 0 ? (
        <p className="px-3 py-3 text-sm text-muted-foreground">No invoices yet.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              <th className={TH}>Status</th>
              <th className={cn(TH, 'text-right')}>Count</th>
              <th className={cn(TH, 'text-right')}>Amount</th>
              <th className={cn(TH, 'text-right')}>Share</th>
              <th className={cn(TH, 'w-24')} aria-hidden="true" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {buckets.map((bucket) => {
              const max = Math.max(...buckets.map((b) => b.count), 1);
              return (
                <tr key={bucket.status}>
                  <td className={cn(TD, 'font-medium text-foreground')}>
                    {humanize(bucket.status)}
                  </td>
                  <td className={cn(TD, 'text-right tabular-nums')}>
                    {formatNumber(bucket.count)}
                  </td>
                  <td className={cn(TD, 'text-right tabular-nums text-muted-foreground')}>
                    {formatCurrency(bucket.total_amount)}
                  </td>
                  <td className={cn(TD, 'text-right tabular-nums text-muted-foreground')}>
                    {pctOf(bucket.count, bucketTotal)}
                  </td>
                  <td className={TD}>
                    <ShareBar value={(bucket.count / max) * 100} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="flex items-center gap-3 border-t border-border px-3 py-2">
        <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
          Trend 14d
        </span>
        <Sparkline data={metrics.submission_trend} />
        <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">
          {formatNumber(submittedTotal)} in 14d · {formatNumber(metrics.submitted_this_month)} this
          month
        </span>
      </div>
    </Panel>
  );
}

function CompliancePanel({ metrics }: { metrics: DashboardComplianceMetrics }) {
  const segments = [
    { key: 'Approved', value: metrics.approved, color: 'oklch(0.55 0.18 142)' },
    { key: 'Pending', value: metrics.pending_review, color: 'oklch(0.65 0.15 76)' },
    { key: 'Expiring', value: metrics.expiring_in_30d, color: 'oklch(0.7 0.13 50)' },
    { key: 'Expired', value: metrics.expired, color: 'oklch(0.62 0.2 25)' },
    { key: 'Missing', value: metrics.missing_required, color: 'oklch(0.65 0.2 15)' },
    { key: 'Rejected', value: metrics.rejected, color: 'oklch(0.55 0.18 0)' },
  ];
  const total = segments.reduce((acc, s) => acc + s.value, 0);
  return (
    <Panel title="Compliance" meta={`${formatNumber(total)} documents tracked`}>
      <div className="px-3 pt-3">
        {/* Single segmented bar — proportions at a glance, no oversized ring. */}
        <div className="flex h-2 w-full overflow-hidden border border-border">
          {total > 0 ? (
            segments
              .filter((s) => s.value > 0)
              .map((s) => (
                <div
                  key={s.key}
                  style={{ width: `${(s.value / total) * 100}%`, backgroundColor: s.color }}
                  title={`${s.key}: ${s.value}`}
                />
              ))
          ) : (
            <div className="w-full bg-muted" />
          )}
        </div>
      </div>
      <table className="mt-2 w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left">
            <th className={TH}>Status</th>
            <th className={cn(TH, 'text-right')}>Documents</th>
            <th className={cn(TH, 'text-right')}>Share</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {segments.map((seg) => (
            <tr key={seg.key}>
              <td className={cn(TD, 'font-medium text-foreground')}>
                <span className="flex items-center gap-2">
                  <span
                    className="inline-block h-2 w-2 shrink-0"
                    style={{ backgroundColor: seg.color }}
                  />
                  {seg.key}
                </span>
              </td>
              <td className={cn(TD, 'text-right tabular-nums')}>{formatNumber(seg.value)}</td>
              <td className={cn(TD, 'text-right tabular-nums text-muted-foreground')}>
                {pctOf(seg.value, total)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

function TicketsPanel({ metrics }: { metrics: DashboardTicketMetrics }) {
  return (
    <Panel title="Support tickets" href="/axiom/tickets" action="Inbox">
      <InlineStats
        items={[
          {
            label: 'On Axiom',
            value: formatNumber(metrics.waiting_on_axiom),
            tone: metrics.waiting_on_axiom > 0 ? 'warning' : 'neutral',
          },
          { label: 'On vendor', value: formatNumber(metrics.waiting_on_vendor) },
          {
            label: 'Urgent/high',
            value: formatNumber(metrics.urgent_open),
            tone: metrics.urgent_open > 0 ? 'danger' : 'neutral',
          },
          {
            label: 'Resolved 7d',
            value: formatNumber(metrics.resolved_last_7d),
            tone: 'success',
          },
        ]}
      />
      <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-x sm:divide-y-0">
        <BreakdownTable title="By category" items={metrics.by_category} />
        <BreakdownTable title="By priority" items={metrics.by_priority} />
      </div>
    </Panel>
  );
}

function BreakdownTable({ title, items }: { title: string; items: DashboardCategoryBucket[] }) {
  const total = items.reduce((acc, i) => acc + i.count, 0);
  return (
    <table className="w-full self-start text-sm">
      <thead>
        <tr className="border-b border-border text-left">
          <th className={TH}>{title}</th>
          <th className={cn(TH, 'text-right')}>Open</th>
          <th className={cn(TH, 'text-right')}>Share</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {items.length === 0 ? (
          <tr>
            <td className={cn(TD, 'text-muted-foreground')} colSpan={3}>
              Nothing open.
            </td>
          </tr>
        ) : (
          items.map((item) => (
            <tr key={item.key}>
              <td className={cn(TD, 'font-medium text-foreground')}>{humanize(item.key)}</td>
              <td className={cn(TD, 'text-right tabular-nums')}>{formatNumber(item.count)}</td>
              <td className={cn(TD, 'text-right tabular-nums text-muted-foreground')}>
                {pctOf(item.count, total)}
              </td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

function SyncPanel({ metrics }: { metrics: DashboardQuickbooksMetrics }) {
  return (
    <Panel title="QuickBooks sync" href="/axiom/sync-monitor" action="Monitor">
      <InlineStats
        items={[
          { label: 'Connections', value: formatNumber(metrics.connections.length) },
          {
            label: 'Running',
            value: formatNumber(metrics.running_count),
            tone: metrics.running_count > 0 ? 'primary' : 'neutral',
          },
          {
            label: 'Failed 24h',
            value: formatNumber(metrics.failed_last_24h),
            tone: metrics.failed_last_24h > 0 ? 'danger' : 'neutral',
          },
          { label: 'Entities', value: formatNumber(metrics.entity_states.length) },
        ]}
      />
      <EntityStatesTable entities={metrics.entity_states} />
    </Panel>
  );
}

function EntityStatesTable({ entities }: { entities: DashboardQbEntityState[] }) {
  if (entities.length === 0) {
    return (
      <p className="px-3 py-3 text-sm text-muted-foreground">
        No QuickBooks sync state recorded yet.
      </p>
    );
  }
  return (
    <div className="max-h-64 overflow-y-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 z-10 bg-card text-left">
          <tr className="border-b border-border">
            <th className={TH}>Entity</th>
            <th className={TH}>Env</th>
            <th className={TH}>Status</th>
            <th className={TH}>Last success</th>
            <th className={cn(TH, 'hidden md:table-cell')}>Last started</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {entities.map((entity) => {
            const badgeStyle = SYNC_BADGE[entity.last_status] ?? SYNC_BADGE.IDLE;
            return (
              <tr key={`${entity.environment ?? 'na'}-${entity.entity_name}`}>
                <td className={cn(TD, 'font-medium text-foreground')}>{entity.entity_name}</td>
                <td className={cn(TD, 'text-muted-foreground')}>{entity.environment ?? '—'}</td>
                <td className={TD}>
                  <Badge variant="outline" className={cn('font-medium', badgeStyle.className)}>
                    {entity.last_status === 'RUNNING' ? (
                      <RefreshCw className="h-3 w-3 animate-spin" />
                    ) : entity.last_status === 'SUCCESS' ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : entity.last_status === 'FAILED' ? (
                      <AlertTriangle className="h-3 w-3" />
                    ) : (
                      <Zap className="h-3 w-3" />
                    )}
                    {entity.last_status}
                  </Badge>
                </td>
                <td className={cn(TD, 'tabular-nums text-muted-foreground')}>
                  {formatDateTime(entity.last_successful_sync_at)}
                </td>
                <td className={cn(TD, 'hidden tabular-nums text-muted-foreground md:table-cell')}>
                  {formatDateTime(entity.last_started_at)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function activityIcon(type: string) {
  if (type.startsWith('invoice')) return Receipt;
  if (type.startsWith('ticket')) return Inbox;
  if (type.includes('approved')) return CheckCircle2;
  if (type.includes('rejected')) return AlertTriangle;
  if (type.startsWith('compliance')) return ShieldCheck;
  return Activity;
}

function activityTone(type: string): Tone {
  if (type.includes('rejected')) return 'danger';
  if (type.includes('approved')) return 'success';
  if (type.startsWith('ticket')) return 'warning';
  if (type.startsWith('invoice')) return 'primary';
  return 'neutral';
}

function ActivityPanel({ items }: { items: DashboardActivityItem[] }) {
  return (
    <Panel title="Recent activity" meta={items.length > 0 ? `${items.length} events` : undefined}>
      {items.length === 0 ? (
        <p className="px-3 py-3 text-sm text-muted-foreground">No recent activity to show.</p>
      ) : (
        <div className="max-h-[480px] overflow-y-auto">
          <ul className="divide-y divide-border">
            {items.map((item, idx) => {
              const Icon = activityIcon(item.type);
              const iconColor = TONE_ICON[activityTone(item.type)];
              const row = (
                <div className="flex items-center gap-2.5 px-3 py-1.5">
                  <Icon className={cn('size-3.5 shrink-0', iconColor)} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                    {item.label}
                  </span>
                  <span className="hidden max-w-40 shrink-0 truncate text-xs text-muted-foreground sm:inline">
                    {item.vendor_name ?? 'Unknown vendor'}
                  </span>
                  <span className="w-14 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                    {formatRelative(item.at)}
                  </span>
                </div>
              );
              return (
                <li key={`${item.type}-${item.at}-${idx}`}>
                  {item.href ? (
                    <Link href={item.href} className="block transition-colors hover:bg-muted/40">
                      {row}
                    </Link>
                  ) : (
                    row
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function LoadingState() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-9" />
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Skeleton className="h-72" />
        <Skeleton className="h-72" />
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </div>
    </div>
  );
}

export function AxiomDashboardPageClient() {
  const { data, error, isPending, isFetching } = useAxiomDashboard();

  return (
    <div className="space-y-3">
      {isFetching ? (
        <div className="flex items-center justify-end text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 border border-border bg-card px-2.5 py-1">
            <RefreshCw className="h-3 w-3 animate-spin" />
            Refreshing
          </span>
        </div>
      ) : null}

      {isPending && !data ? <LoadingState /> : null}

      {error && !data ? (
        <div className="border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          {error instanceof Error ? error.message : 'Failed to load dashboard.'}
        </div>
      ) : null}

      {data ? (
        <>
          <SummaryBar
            vendors={data.vendors}
            invoices={data.invoices}
            tickets={data.tickets}
            compliance={data.compliance}
            quickbooks={data.quickbooks}
          />
          {/* Masonry: panels flow and balance across two columns so a short
           *  panel never leaves a tall empty gap beside a taller neighbour. */}
          <div className="columns-1 gap-3 xl:columns-2 [&>*]:mb-3 [&>*:last-child]:mb-0 [&>*]:break-inside-avoid">
            <InvoicesPanel metrics={data.invoices} />
            <TicketsPanel metrics={data.tickets} />
            <SyncPanel metrics={data.quickbooks} />
            <CompliancePanel metrics={data.compliance} />
            <ActivityPanel items={data.recent_activity} />
          </div>
        </>
      ) : null}
    </div>
  );
}
