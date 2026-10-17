'use client';

import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { formatMoney, type VendorWorkerItem } from '@/lib/vendor-workspace-shared';

type SortField = 'name' | 'currency' | 'rate';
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

export function VendorWorkersList({ workers }: VendorWorkersListProps) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortState>({ field: 'name', dir: 'asc' });

  const visibleWorkers = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? workers.filter((worker) => {
          const haystack = [worker.display_name, worker.currency_code]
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
      if (sort.field === 'currency') {
        return (a.currency_code ?? 'USD').localeCompare(b.currency_code ?? 'USD');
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

  // Sortable column header — click cycles asc → desc → off.
  function SortHeader({
    field,
    children,
    align = 'left',
  }: {
    field: SortField;
    children: React.ReactNode;
    align?: 'left' | 'right';
  }) {
    const active = sort?.field === field;
    return (
      <th className={cn('px-3 py-2', align === 'right' && 'text-right')}>
        <button
          type="button"
          onClick={() => cycleSort(field)}
          aria-pressed={active}
          className={cn(
            'ax-label inline-flex items-center gap-1 transition-colors hover:text-foreground',
            active && 'text-foreground',
          )}
        >
          {children}
          {active ? (
            sort?.dir === 'asc' ? (
              <ArrowUp className="size-3" />
            ) : (
              <ArrowDown className="size-3" />
            )
          ) : null}
        </button>
      </th>
    );
  }

  return (
    <div className="space-y-3">
      {/* Toolbar: short search + inline count */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:max-w-xs">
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
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
        <p className="text-xs tabular-nums text-muted-foreground">
          <span className="font-semibold text-foreground">{visibleWorkers.length}</span> of{' '}
          {workers.length} candidates
        </p>
      </div>

      {/* Dense table — no avatar cards, no initials */}
      <div className="overflow-hidden border border-border">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40">
              <tr className="text-left">
                <SortHeader field="name">Candidate</SortHeader>
                <SortHeader field="currency">Currency</SortHeader>
                <SortHeader field="rate" align="right">
                  Rate
                </SortHeader>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visibleWorkers.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-3 py-6 text-center text-muted-foreground">
                    No matches. Try a different search term or clear the filter.
                  </td>
                </tr>
              ) : (
                visibleWorkers.map((worker) => {
                  const hasRate =
                    worker.default_pay_rate !== null &&
                    worker.default_pay_rate !== undefined;
                  return (
                    <tr
                      key={worker.worker_id}
                      className="transition-colors hover:bg-muted/40"
                    >
                      <td className="max-w-[20rem] truncate px-3 py-2 font-medium text-foreground">
                        {worker.display_name}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                        {worker.currency_code ?? 'USD'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {hasRate ? (
                          <span className="font-mono tabular-nums text-foreground">
                            {formatMoney(worker.default_pay_rate)}
                            <span className="ml-1 text-[11px] text-muted-foreground">/hr</span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground/60">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
