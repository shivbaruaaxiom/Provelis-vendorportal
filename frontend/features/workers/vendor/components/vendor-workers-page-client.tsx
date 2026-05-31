'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Banknote,
  CircleDollarSign,
  Sparkles,
  Users,
} from 'lucide-react';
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

function SummaryStat({
  label,
  value,
  hint,
  icon,
  accent,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: React.ReactNode;
  accent?: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border/60 bg-card px-4 py-3">
      <div
        className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${accent ?? 'bg-primary/10 text-primary'}`}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <p className="truncate text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
          {label}
        </p>
        <p className="truncate text-base font-semibold text-foreground">
          {value}
        </p>
        {hint && (
          <p className="truncate text-[11px] text-muted-foreground">{hint}</p>
        )}
      </div>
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
    <div className="space-y-6">
      {/* Page header */}
      <section className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">
            Vendor Directory
          </p>
          <h1 className="mt-1 text-3xl font-semibold text-foreground">
            Candidates
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Review the candidates currently associated with your organization in
            the portal before starting invoice submission.
          </p>
        </div>
        <Button asChild>
          <Link href="/vendor/create-invoice">
            Create Invoice
            <ArrowRight className="ml-2 size-4" />
          </Link>
        </Button>
      </section>

      {/* Summary stats */}
      {!isInitialLoading && !errorMessage && workers.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryStat
            label="Total candidates"
            value={String(stats.total)}
            hint={`${stats.configured} with rate · ${stats.total - stats.configured} pending`}
            icon={<Users className="size-5" />}
          />
          <SummaryStat
            label="Average rate"
            value={
              stats.avg !== null
                ? `${formatCurrency(stats.avg, stats.primaryCurrency)} /hr`
                : 'Not set'
            }
            hint={
              stats.configured === 0
                ? 'No rates configured yet'
                : `Across ${stats.configured} candidate${stats.configured === 1 ? '' : 's'}`
            }
            icon={<CircleDollarSign className="size-5" />}
            accent="bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-400"
          />
          <SummaryStat
            label="Top rate"
            value={
              stats.max !== null
                ? `${formatCurrency(stats.max, stats.primaryCurrency)} /hr`
                : 'Not set'
            }
            hint={stats.max !== null ? 'Highest configured rate' : 'Awaiting setup'}
            icon={<Banknote className="size-5" />}
            accent="bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
          />
          <SummaryStat
            label="Currencies"
            value={stats.currencies > 0 ? String(stats.currencies) : '—'}
            hint={
              stats.currencies > 0
                ? `Primary · ${stats.primaryCurrency}`
                : 'No currency assigned'
            }
            icon={<Sparkles className="size-5" />}
            accent="bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-400"
          />
        </div>
      )}

      {/* List */}
      <Card className="overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-5 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Users className="size-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">
                Candidate list
              </p>
              <p className="text-[11px] text-muted-foreground">
                Vendor-facing candidate summary available in the workspace
              </p>
            </div>
          </div>
          {isFetching && !isInitialLoading ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
              <span className="size-1.5 animate-pulse rounded-full bg-primary" />
              Refreshing
            </span>
          ) : null}
        </div>

        <div className="p-5">
          {isInitialLoading ? (
            <div className="flex items-center gap-2 rounded-xl border border-dashed border-border/60 bg-background px-4 py-6 text-sm text-muted-foreground">
              <Sparkles className="size-4 animate-pulse text-primary" />
              Loading candidates...
            </div>
          ) : errorMessage ? (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
              {errorMessage}
            </div>
          ) : workers.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/60 bg-muted/10 py-12 text-center">
              <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-muted">
                <Users className="size-5 text-muted-foreground/60" />
              </div>
              <p className="text-sm font-medium text-foreground">
                No candidates yet
              </p>
              <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                No candidates are currently available in this workspace.
              </p>
            </div>
          ) : (
            <VendorWorkersList workers={workers} />
          )}
        </div>
      </Card>
    </div>
  );
}
