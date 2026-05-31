'use client';

import { useMemo, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowDownWideNarrow,
  ArrowUpAZ,
  ArrowUpWideNarrow,
  Search,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatMoney, type VendorWorkerItem } from '@/lib/vendor-workspace-shared';

type SortField = 'name' | 'rate';
type SortState = { field: SortField; dir: 'asc' | 'desc' } | null;

interface VendorWorkersListProps {
  workers: VendorWorkerItem[];
}

function rateValue(worker: VendorWorkerItem): number {
  if (worker.default_pay_rate === null || worker.default_pay_rate === undefined) {
    return Number.NEGATIVE_INFINITY;
  }
  const numeric =
    typeof worker.default_pay_rate === 'number'
      ? worker.default_pay_rate
      : Number(worker.default_pay_rate);
  return Number.isNaN(numeric) ? Number.NEGATIVE_INFINITY : numeric;
}

function getInitials(name: string | null | undefined) {
  if (!name) return '?';
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'
  );
}

function workerPalette(name: string | null | undefined) {
  const palettes = [
    'bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
    'bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
    'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
    'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300',
    'bg-teal-100 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300',
  ];
  const key = name ?? 'unknown';
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return palettes[hash % palettes.length];
}

export function VendorWorkersList({ workers }: VendorWorkersListProps) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortState>({ field: 'name', dir: 'asc' });

  const visibleWorkers = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? workers.filter((worker) => {
          const haystack = [
            worker.display_name,
            worker.currency_code,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return haystack.includes(q);
        })
      : workers;

    if (!sort) return filtered;
    const sorted = [...filtered].sort((a, b) => {
      if (sort.field === 'name') {
        return a.display_name.localeCompare(b.display_name);
      }
      return rateValue(a) - rateValue(b);
    });
    return sort.dir === 'desc' ? sorted.reverse() : sorted;
  }, [workers, query, sort]);

  function cycleSort(field: SortField) {
    setSort((prev) => {
      if (!prev || prev.field !== field) return { field, dir: 'asc' };
      if (prev.dir === 'asc') return { field, dir: 'desc' };
      return null;
    });
  }

  const nameActive = sort?.field === 'name';
  const rateActive = sort?.field === 'rate';
  const nameLabel = nameActive
    ? sort?.dir === 'asc'
      ? 'Name: A → Z'
      : 'Name: Z → A'
    : 'Sort by name';
  const rateLabel = rateActive
    ? sort?.dir === 'asc'
      ? 'Rate: low to high'
      : 'Rate: high to low'
    : 'Sort by rate';
  const NameIcon = nameActive && sort?.dir === 'desc' ? ArrowUpAZ : ArrowDownAZ;
  const RateIcon =
    rateActive && sort?.dir === 'desc' ? ArrowDownWideNarrow : ArrowUpWideNarrow;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search candidates…"
            className="pl-9 pr-9"
            aria-label="Search candidates"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={nameActive ? 'default' : 'outline'}
            size="sm"
            onClick={() => cycleSort('name')}
            aria-pressed={nameActive}
            className="gap-1.5"
          >
            <NameIcon className="size-3.5" />
            {nameLabel}
          </Button>
          <Button
            type="button"
            variant={rateActive ? 'default' : 'outline'}
            size="sm"
            onClick={() => cycleSort('rate')}
            aria-pressed={rateActive}
            className="gap-1.5"
          >
            <RateIcon className="size-3.5" />
            {rateLabel}
          </Button>
          <p className="text-xs tabular-nums text-muted-foreground">
            <span className="font-semibold text-foreground">
              {visibleWorkers.length}
            </span>{' '}
            of {workers.length}
          </p>
        </div>
      </div>

      {/* List */}
      {visibleWorkers.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/60 bg-muted/10 py-10 text-center">
          <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-muted">
            <Search className="size-4 text-muted-foreground/60" />
          </div>
          <p className="text-sm font-medium text-foreground">No matches</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Try a different search term or clear the filter.
          </p>
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {visibleWorkers.map((worker) => {
            const rate = formatMoney(worker.default_pay_rate);
            const currency = worker.currency_code ?? 'USD';
            const hasRate =
              worker.default_pay_rate !== null &&
              worker.default_pay_rate !== undefined;

            return (
              <div
                key={worker.worker_id}
                className="group relative flex items-center gap-3 overflow-hidden rounded-xl border border-border/60 bg-card px-3.5 py-3 transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md"
              >
                {/* Hover-only accent bar on the left edge */}
                <span
                  className="absolute inset-y-0 left-0 w-[2px] bg-gradient-to-b from-primary via-primary/60 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                  aria-hidden
                />

                {/* Avatar */}
                <div
                  className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-[13px] font-semibold ${workerPalette(worker.display_name)}`}
                  aria-hidden
                >
                  {getInitials(worker.display_name)}
                </div>

                {/* Identity */}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {worker.display_name}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/70">
                    {currency}
                  </p>
                </div>

                {/* Rate */}
                <div className="flex shrink-0 flex-col items-end leading-none">
                  {hasRate ? (
                    <>
                      <span className="text-base font-semibold tabular-nums text-foreground">
                        {rate}
                      </span>
                      <span className="mt-1 text-[10px] font-medium uppercase tracking-widest text-muted-foreground/70">
                        per hour
                      </span>
                    </>
                  ) : (
                    <span className="rounded-full border border-dashed border-border/60 px-2 py-0.5 text-[10px] font-medium italic text-muted-foreground">
                      No rate
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
