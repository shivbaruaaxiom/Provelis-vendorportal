'use client';

import Link from 'next/link';
import { useId } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  Inbox,
  Receipt,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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

const TONE_CLASSES: Record<
  Tone,
  { iconBg: string; iconText: string; ring: string; value: string }
> = {
  neutral: {
    iconBg: 'bg-muted',
    iconText: 'text-muted-foreground',
    ring: 'ring-border',
    value: 'text-foreground',
  },
  primary: {
    iconBg: 'bg-primary/10',
    iconText: 'text-primary',
    ring: 'ring-primary/20',
    value: 'text-foreground',
  },
  success: {
    iconBg: 'bg-emerald-500/10',
    iconText: 'text-emerald-600 dark:text-emerald-400',
    ring: 'ring-emerald-500/20',
    value: 'text-emerald-700 dark:text-emerald-300',
  },
  warning: {
    iconBg: 'bg-amber-500/10',
    iconText: 'text-amber-600 dark:text-amber-400',
    ring: 'ring-amber-500/20',
    value: 'text-amber-700 dark:text-amber-400',
  },
  danger: {
    iconBg: 'bg-destructive/10',
    iconText: 'text-destructive',
    ring: 'ring-destructive/20',
    value: 'text-destructive',
  },
};

const SYNC_BADGE: Record<string, { className: string; label?: string }> = {
  SUCCESS: {
    className:
      'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
  },
  RUNNING: {
    className: 'bg-primary/10 text-primary border-primary/20',
  },
  IDLE: {
    className: 'bg-muted text-muted-foreground border-border',
  },
  FAILED: {
    className: 'bg-destructive/10 text-destructive border-destructive/20',
  },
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
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function humanize(value: string) {
  return value
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

interface KpiTileProps {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: Tone;
  helper?: React.ReactNode;
  href?: string;
}

function KpiTile({ label, value, icon: Icon, tone = 'neutral', helper, href }: KpiTileProps) {
  const t = TONE_CLASSES[tone];
  const content = (
    <Card
      className={cn(
        'group relative h-full gap-0 overflow-hidden py-5 ring-1 transition-shadow',
        t.ring,
        href ? 'hover:shadow-md' : '',
      )}
    >
      <CardContent className="flex h-full items-start gap-4">
        <div
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-lg',
            t.iconBg,
            t.iconText,
          )}
        >
          <Icon className="h-5 w-5" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-[2.4em] items-start justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase leading-snug tracking-[0.16em] text-muted-foreground">
              {label}
            </p>
            {href ? (
              <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
            ) : null}
          </div>
          <p className={cn('mt-1 text-3xl font-semibold tabular-nums leading-tight', t.value)}>
            {value}
          </p>
          {helper ? (
            <div className="mt-1 text-xs text-muted-foreground">{helper}</div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
  return href ? <Link href={href}>{content}</Link> : content;
}

function AreaSparkline({ data, height = 88 }: { data: DashboardTrendPoint[]; height?: number }) {
  const gradientId = useId();
  if (data.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        No activity in the last 14 days.
      </div>
    );
  }
  const width = 320;
  const max = Math.max(...data.map((p) => p.count), 1);
  const gap = 4;
  const barWidth = Math.max(2, (width - gap * (data.length - 1)) / data.length);
  const radius = Math.min(3, barWidth / 2);
  const baseline = height - 1;
  const minBarHeight = 2;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full"
      preserveAspectRatio="none"
      role="img"
      aria-label="Trend over the last 14 days"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.95" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.55" />
        </linearGradient>
      </defs>
      {data.map((point, i) => {
        const x = i * (barWidth + gap);
        const computedHeight = (point.count / max) * (height - 6);
        const h = point.count > 0 ? Math.max(minBarHeight, computedHeight) : minBarHeight;
        const y = baseline - h;
        const isEmpty = point.count === 0;
        return (
          <rect
            key={point.date}
            x={x}
            y={y}
            width={barWidth}
            height={h}
            rx={radius}
            ry={radius}
            fill={isEmpty ? 'var(--muted)' : `url(#${gradientId})`}
          >
            <title>{`${point.date}: ${point.count}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}

function ProgressBar({ value, tone = 'primary' }: { value: number; tone?: Tone }) {
  const barClass =
    tone === 'success'
      ? 'bg-emerald-500'
      : tone === 'warning'
        ? 'bg-amber-500'
        : tone === 'danger'
          ? 'bg-destructive'
          : 'bg-primary';
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div
        className={cn('h-full rounded-full', barClass)}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

function HeaderSection({
  isFetching,
  updatedAt,
}: {
  isFetching: boolean;
  updatedAt: number;
}) {
  return (
    <section className="pb-1">
      <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
        Axiom Internal
      </p>
      <div className="mt-2 flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-3xl font-semibold text-foreground">
            Finance operations dashboard
          </h1>
          <p className="mt-1.5 max-w-3xl text-sm text-muted-foreground">
            Vendor activity, invoice flow, ticket queue, compliance health, and QuickBooks
            sync — at a glance.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {isFetching ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1">
              <RefreshCw className="h-3 w-3 animate-spin" />
              Refreshing
            </span>
          ) : updatedAt ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1">
              <Clock className="h-3 w-3" />
              Updated {formatRelative(new Date(updatedAt).toISOString())}
            </span>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function HeroKpis({
  vendors,
  invoices,
  tickets,
  compliance,
}: {
  vendors: DashboardVendorMetrics;
  invoices: DashboardInvoiceMetrics;
  tickets: DashboardTicketMetrics;
  compliance: DashboardComplianceMetrics;
}) {
  const needsReview = invoices.pending_axiom_review + invoices.needs_vendor_action;
  const complianceAttention =
    compliance.missing_required + compliance.expired + compliance.expiring_in_30d;
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile
        label="Active vendors"
        value={formatNumber(vendors.active)}
        icon={Building2}
        tone="primary"
        href="/axiom/vendors"
        helper={
          <span className="inline-flex items-center gap-1">
            <Users className="h-3 w-3" />
            {formatNumber(vendors.active_users)} portal users
            {vendors.created_last_30d > 0 ? (
              <>
                {' · '}
                <span className="text-emerald-600 dark:text-emerald-400">
                  +{formatNumber(vendors.created_last_30d)} in 30d
                </span>
              </>
            ) : null}
          </span>
        }
      />
      <KpiTile
        label="Invoices needing attention"
        value={formatNumber(needsReview)}
        icon={Receipt}
        tone={needsReview > 0 ? 'warning' : 'neutral'}
        href="/axiom/invoice-review"
        helper={
          <span>
            {formatNumber(invoices.pending_axiom_review)} pending Axiom ·{' '}
            {formatNumber(invoices.needs_vendor_action)} need vendor
          </span>
        }
      />
      <KpiTile
        label="Open tickets"
        value={formatNumber(tickets.open)}
        icon={Inbox}
        tone={tickets.urgent_open > 0 ? 'danger' : tickets.waiting_on_axiom > 0 ? 'warning' : 'neutral'}
        href="/axiom/tickets"
        helper={
          <span>
            {formatNumber(tickets.waiting_on_axiom)} waiting on Axiom
            {tickets.urgent_open > 0 ? (
              <>
                {' · '}
                <span className="text-destructive">
                  {formatNumber(tickets.urgent_open)} urgent
                </span>
              </>
            ) : null}
          </span>
        }
      />
      <KpiTile
        label="Compliance attention"
        value={formatNumber(complianceAttention)}
        icon={ShieldCheck}
        tone={
          compliance.missing_required > 0 || compliance.expired > 0
            ? 'danger'
            : compliance.expiring_in_30d > 0 || compliance.pending_review > 0
              ? 'warning'
              : 'success'
        }
        helper={
          <span>
            {formatNumber(compliance.pending_review)} to review ·{' '}
            {formatNumber(compliance.expiring_in_30d)} expiring soon
          </span>
        }
      />
    </div>
  );
}

function InvoicesPanel({ metrics }: { metrics: DashboardInvoiceMetrics }) {
  const buckets = [...metrics.by_status].sort((a, b) => b.count - a.count).slice(0, 5);
  const submittedTotal = metrics.submission_trend.reduce((acc, p) => acc + p.count, 0);
  return (
    <Card className="gap-4">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
            <FileText className="h-4 w-4" />
          </span>
          <CardTitle>Invoice operations</CardTitle>
        </div>
        <Link
          href="/axiom/invoice-review"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          Review queue
          <ArrowUpRight className="h-3 w-3" />
        </Link>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MicroStat
            label="Pending review"
            value={formatNumber(metrics.pending_axiom_review)}
            tone={metrics.pending_axiom_review > 0 ? 'warning' : 'neutral'}
          />
          <MicroStat
            label="Vendor action"
            value={formatNumber(metrics.needs_vendor_action)}
            tone={metrics.needs_vendor_action > 0 ? 'warning' : 'neutral'}
          />
          <MicroStat
            label="Payable"
            value={formatNumber(metrics.payable)}
            sub={formatCurrency(metrics.total_payable_amount)}
          />
          <MicroStat
            label="Paid this month"
            value={formatNumber(metrics.paid_this_month)}
            sub={formatCurrency(metrics.total_paid_this_month)}
            tone="success"
          />
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                Submission trend · 14d
              </p>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
                <TrendingUp className="h-3 w-3 text-primary" />
                {formatNumber(submittedTotal)} total
              </span>
            </div>
            <div className="mt-3">
              <AreaSparkline data={metrics.submission_trend} />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {formatNumber(metrics.submitted_this_month)} submitted this month
            </p>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Pipeline by status
            </p>
            <ul className="mt-3 space-y-3">
              {buckets.map((bucket) => {
                const max = Math.max(...buckets.map((b) => b.count), 1);
                const pct = Math.round((bucket.count / max) * 100);
                return (
                  <li key={bucket.status} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate text-foreground">
                        {humanize(bucket.status)}
                      </span>
                      <span className="flex items-baseline gap-3 tabular-nums">
                        <span className="text-xs text-muted-foreground">
                          {formatCurrency(bucket.total_amount)}
                        </span>
                        <span className="font-semibold">{formatNumber(bucket.count)}</span>
                      </span>
                    </div>
                    <ProgressBar value={pct} />
                  </li>
                );
              })}
              {buckets.length === 0 ? (
                <li className="text-sm text-muted-foreground">No invoices yet.</li>
              ) : null}
            </ul>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function MicroStat({
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: Tone;
}) {
  const t = TONE_CLASSES[tone];
  return (
    <div className="rounded-lg border border-border bg-card/50 px-3 py-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </p>
      <p className={cn('mt-1 text-xl font-semibold tabular-nums', t.value)}>{value}</p>
      {sub ? <p className="text-[11px] text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

function TicketsPanel({ metrics }: { metrics: DashboardTicketMetrics }) {
  return (
    <Card className="gap-4">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Inbox className="h-4 w-4" />
          </span>
          <CardTitle>Support tickets</CardTitle>
        </div>
        <Link
          href="/axiom/tickets"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          Inbox
          <ArrowUpRight className="h-3 w-3" />
        </Link>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MicroStat
            label="Waiting on Axiom"
            value={formatNumber(metrics.waiting_on_axiom)}
            tone={metrics.waiting_on_axiom > 0 ? 'warning' : 'neutral'}
          />
          <MicroStat
            label="Waiting on vendor"
            value={formatNumber(metrics.waiting_on_vendor)}
          />
          <MicroStat
            label="Urgent / high"
            value={formatNumber(metrics.urgent_open)}
            tone={metrics.urgent_open > 0 ? 'danger' : 'neutral'}
          />
          <MicroStat
            label="Resolved · 7d"
            value={formatNumber(metrics.resolved_last_7d)}
            tone="success"
          />
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="rounded-lg border border-border bg-card p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Tickets created · 14d
            </p>
            <div className="mt-3">
              <AreaSparkline data={metrics.creation_trend} />
            </div>
          </div>
          <div className="space-y-4">
            <BreakdownList title="Open by category" items={metrics.by_category.slice(0, 5)} />
            <BreakdownList title="Open by priority" items={metrics.by_priority} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function BreakdownList({ title, items }: { title: string; items: DashboardCategoryBucket[] }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
        {title}
      </p>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">Nothing open.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {items.map((item) => {
            const max = Math.max(...items.map((i) => i.count), 1);
            const pct = Math.round((item.count / max) * 100);
            return (
              <li key={item.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate text-foreground">{humanize(item.key)}</span>
                  <span className="font-medium tabular-nums">{formatNumber(item.count)}</span>
                </div>
                <ProgressBar value={pct} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ComplianceDonut({ metrics }: { metrics: DashboardComplianceMetrics }) {
  const segments = [
    { key: 'Approved', value: metrics.approved, color: 'oklch(0.55 0.18 142)' },
    { key: 'Pending', value: metrics.pending_review, color: 'oklch(0.65 0.15 76)' },
    { key: 'Expiring', value: metrics.expiring_in_30d, color: 'oklch(0.7 0.13 50)' },
    { key: 'Expired', value: metrics.expired, color: 'oklch(0.62 0.2 25)' },
    { key: 'Missing', value: metrics.missing_required, color: 'oklch(0.65 0.2 15)' },
    { key: 'Rejected', value: metrics.rejected, color: 'oklch(0.55 0.18 0)' },
  ];
  const total = segments.reduce((acc, s) => acc + s.value, 0);
  const radius = 56;
  const stroke = 14;
  const circumference = 2 * Math.PI * radius;

  let cursor = 0;
  return (
    <Card className="gap-4">
      <CardHeader className="flex flex-row items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
          <ShieldCheck className="h-4 w-4" />
        </span>
        <CardTitle>Compliance health</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex items-center gap-6">
          <div className="relative h-36 w-36 shrink-0">
            <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90">
              <circle
                cx={80}
                cy={80}
                r={radius}
                fill="none"
                stroke="var(--muted)"
                strokeWidth={stroke}
              />
              {total > 0
                ? segments.map((seg) => {
                    if (seg.value === 0) return null;
                    const length = (seg.value / total) * circumference;
                    const dasharray = `${length} ${circumference - length}`;
                    const offset = -cursor;
                    cursor += length;
                    return (
                      <circle
                        key={seg.key}
                        cx={80}
                        cy={80}
                        r={radius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={stroke}
                        strokeDasharray={dasharray}
                        strokeDashoffset={offset}
                        strokeLinecap="butt"
                      />
                    );
                  })
                : null}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <p className="text-2xl font-semibold tabular-nums">{formatNumber(total)}</p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                Documents
              </p>
            </div>
          </div>
          <ul className="grid flex-1 grid-cols-2 gap-x-4 gap-y-2 text-sm">
            {segments.map((seg) => (
              <li key={seg.key} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 truncate text-muted-foreground">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: seg.color }}
                  />
                  {seg.key}
                </span>
                <span className="tabular-nums font-medium">{formatNumber(seg.value)}</span>
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}

function SyncPanel({ metrics }: { metrics: DashboardQuickbooksMetrics }) {
  return (
    <Card className="gap-4">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
            <RefreshCw className="h-4 w-4" />
          </span>
          <CardTitle>QuickBooks sync</CardTitle>
        </div>
        <Link
          href="/axiom/sync-monitor"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          Monitor
          <ArrowUpRight className="h-3 w-3" />
        </Link>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MicroStat
            label="Connections"
            value={formatNumber(metrics.connections.length)}
          />
          <MicroStat
            label="Running"
            value={formatNumber(metrics.running_count)}
            tone={metrics.running_count > 0 ? 'primary' : 'neutral'}
          />
          <MicroStat
            label="Failed · 24h"
            value={formatNumber(metrics.failed_last_24h)}
            tone={metrics.failed_last_24h > 0 ? 'danger' : 'neutral'}
          />
          <MicroStat
            label="Entities"
            value={formatNumber(metrics.entity_states.length)}
          />
        </div>
        <EntityStatesTable entities={metrics.entity_states} />
      </CardContent>
    </Card>
  );
}

function EntityStatesTable({ entities }: { entities: DashboardQbEntityState[] }) {
  if (entities.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No QuickBooks sync state recorded yet.</p>
    );
  }
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted/40 text-left text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-semibold">Entity</th>
            <th className="px-3 py-2 font-semibold">Env</th>
            <th className="px-3 py-2 font-semibold">Status</th>
            <th className="px-3 py-2 font-semibold">Last success</th>
            <th className="hidden px-3 py-2 font-semibold md:table-cell">Last started</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border bg-card">
          {entities.map((entity) => {
            const badgeStyle =
              SYNC_BADGE[entity.last_status] ?? SYNC_BADGE.IDLE;
            return (
              <tr key={`${entity.environment ?? 'na'}-${entity.entity_name}`}>
                <td className="px-3 py-2.5 font-medium text-foreground">
                  {entity.entity_name}
                </td>
                <td className="px-3 py-2.5 text-muted-foreground">
                  {entity.environment ?? '—'}
                </td>
                <td className="px-3 py-2.5">
                  <Badge
                    variant="outline"
                    className={cn('font-medium', badgeStyle.className)}
                  >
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
                <td className="px-3 py-2.5 text-muted-foreground">
                  {formatDateTime(entity.last_successful_sync_at)}
                </td>
                <td className="hidden px-3 py-2.5 text-muted-foreground md:table-cell">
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
    <Card className="gap-4">
      <CardHeader className="flex flex-row items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Activity className="h-4 w-4" />
        </span>
        <CardTitle>Recent activity</CardTitle>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No recent activity to show.</p>
        ) : (
          <ol className="relative space-y-0">
            {items.map((item, idx) => {
              const Icon = activityIcon(item.type);
              const t = TONE_CLASSES[activityTone(item.type)];
              const isLast = idx === items.length - 1;
              const row = (
                <div className="flex gap-3">
                  <div className="relative flex flex-col items-center">
                    <span
                      className={cn(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-full ring-2 ring-background',
                        t.iconBg,
                        t.iconText,
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    {!isLast ? (
                      <span className="mt-1 w-px flex-1 bg-border" aria-hidden />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1 pb-4">
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-sm font-medium text-foreground">
                        {item.label}
                      </p>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {formatRelative(item.at)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {item.vendor_name ?? 'Unknown vendor'}
                    </p>
                  </div>
                </div>
              );
              return (
                <li key={`${item.type}-${item.at}-${idx}`} className="relative">
                  {item.href ? (
                    <Link
                      href={item.href}
                      className="block rounded-md transition-colors hover:bg-muted/40"
                    >
                      {row}
                    </Link>
                  ) : (
                    row
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

function LoadingState() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <Skeleton key={idx} className="h-28 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-xl" />
      <Skeleton className="h-72 rounded-xl" />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[2fr_1fr]">
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    </div>
  );
}

export function AxiomDashboardPageClient() {
  const { data, error, isPending, isFetching, dataUpdatedAt } = useAxiomDashboard();

  return (
    <div className="space-y-6">
      <HeaderSection isFetching={isFetching} updatedAt={dataUpdatedAt} />

      {isPending && !data ? <LoadingState /> : null}

      {error && !data ? (
        <Card className="border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          {error instanceof Error ? error.message : 'Failed to load dashboard.'}
        </Card>
      ) : null}

      {data ? (
        <>
          <HeroKpis
            vendors={data.vendors}
            invoices={data.invoices}
            tickets={data.tickets}
            compliance={data.compliance}
          />
          <InvoicesPanel metrics={data.invoices} />
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <TicketsPanel metrics={data.tickets} />
            <ComplianceDonut metrics={data.compliance} />
          </div>
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <SyncPanel metrics={data.quickbooks} />
            <ActivityPanel items={data.recent_activity} />
          </div>
        </>
      ) : null}
    </div>
  );
}
