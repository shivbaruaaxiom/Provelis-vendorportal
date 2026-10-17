'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { VendorWorkersList } from '@/components/vendor/vendor-workers-list';
import { useVendorWorkers } from '@/features/workers/vendor/hooks/use-vendor-workers';
import { type VendorWorkerItem } from '@/features/workers/vendor/types';

interface VendorWorkersPageClientProps {
  initialWorkers?: VendorWorkerItem[];
  initialError?: string | null;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : null;
}

function rateValue(worker: VendorWorkerItem): number | null {
  if (worker.default_pay_rate === null || worker.default_pay_rate === undefined) {
    return null;
  }
  const numeric =
    typeof worker.default_pay_rate === 'number'
      ? worker.default_pay_rate
      : Number(worker.default_pay_rate);
  return Number.isNaN(numeric) ? null : numeric;
}

function formatCurrency(value: number | null, currency: string | null) {
  if (value === null) return null;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency ?? 'USD'} ${value.toFixed(2)}`;
  }
}

/** One-line KPI cell — label and value inline, never a boxed panel. */
function SummaryStat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="flex items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0">
      <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </span>
      <span className="text-sm font-bold tabular-nums text-foreground">{value}</span>
      {hint ? (
        <span className="hidden text-[11px] text-muted-foreground lg:inline">{hint}</span>
      ) : null}
    </div>
  );
}

export function VendorWorkersPageClient({
  initialWorkers,
  initialError = null,
}: VendorWorkersPageClientProps) {
  const {
    data,
    error,
    isFetchedAfterMount,
    isPending,
    isFetching,
  } = useVendorWorkers(initialError ? undefined : initialWorkers);
  const workers = data ?? initialWorkers ?? [];
  const errorMessage =
    getErrorMessage(error) ?? (isFetchedAfterMount ? null : initialError);
  const isInitialLoading = isPending && workers.length === 0;

  const stats = useMemo(() => {
    const rates = workers
      .map((w) => rateValue(w))
      .filter((v): v is number => v !== null);
    const currencies = new Set(
      workers.map((w) => w.currency_code ?? 'USD').filter(Boolean),
    );
    const primaryCurrency =
      [...currencies][0] ?? workers[0]?.currency_code ?? 'USD';
    const avg =
      rates.length > 0
        ? rates.reduce((a, b) => a + b, 0) / rates.length
        : null;
    const max = rates.length > 0 ? Math.max(...rates) : null;
    return {
      total: workers.length,
      configured: rates.length,
      currencies: currencies.size,
      primaryCurrency,
      avg,
      max,
    };
  }, [workers]);

  return (
    <div className="space-y-3">
      {/* KPI strip + quick action on one line */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!isInitialLoading && !errorMessage && workers.length > 0 ? (
          <div className="flex flex-wrap items-stretch border border-border bg-card">
            <SummaryStat
              label="Candidates"
              value={String(stats.total)}
              hint={`${stats.configured} with rate · ${stats.total - stats.configured} pending`}
            />
            <SummaryStat
              label="Avg rate"
              value={
                stats.avg !== null
                  ? `${formatCurrency(stats.avg, stats.primaryCurrency)}/hr`
                  : '—'
              }
            />
            <SummaryStat
              label="Top rate"
              value={
                stats.max !== null
                  ? `${formatCurrency(stats.max, stats.primaryCurrency)}/hr`
                  : '—'
              }
            />
            <SummaryStat
              label="Currencies"
              value={stats.currencies > 0 ? String(stats.currencies) : '—'}
              hint={stats.currencies > 0 ? `primary ${stats.primaryCurrency}` : undefined}
            />
          </div>
        ) : (
          <div />
        )}
        <div className="flex items-center gap-3">
          {isFetching && !isInitialLoading ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
              <span className="size-1.5 animate-pulse bg-primary" />
              Refreshing
            </span>
          ) : null}
          <Button asChild size="sm">
            <Link href="/vendor/create-invoice">
              Create Invoice
              <ArrowRight className="ml-1.5 size-3.5" />
            </Link>
          </Button>
        </div>
      </div>

      {/* List */}
      {isInitialLoading ? (
        <Card className="p-4 text-sm text-muted-foreground">Loading candidates...</Card>
      ) : errorMessage ? (
        <Card className="border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {errorMessage}
        </Card>
      ) : workers.length === 0 ? (
        <Card className="px-3 py-3 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">No candidates yet.</span> No candidates
          are currently available in this workspace.
        </Card>
      ) : (
        <VendorWorkersList workers={workers} />
      )}
    </div>
  );
}
