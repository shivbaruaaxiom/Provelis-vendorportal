'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  formatInvoiceAmount,
  formatInvoiceStatusDate,
  formatVendorInvoiceStatus,
  mapVendorInvoiceStatusTone,
} from '@/lib/vendor-invoice-status';
import type { VendorInvoiceStatusItem } from '@/features/invoices/vendor/types';

type SortField = 'invoice' | 'name' | 'amount' | 'date';
type SortState = { field: SortField; dir: 'asc' | 'desc' } | null;

interface VendorInvoiceStatusListProps {
  invoices: VendorInvoiceStatusItem[];
}

/** Square status chip — sharp edges, tone-driven (no rounded badge). */
function statusChipTone(status: string) {
  switch (mapVendorInvoiceStatusTone(status)) {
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

function workerSortKey(invoice: VendorInvoiceStatusItem): string {
  return (invoice.worker_names ?? '').trim().toLowerCase();
}

function dateSortKey(invoice: VendorInvoiceStatusItem): number {
  const raw = invoice.submitted_at ?? invoice.invoice_date;
  if (!raw) return Number.NEGATIVE_INFINITY;
  const ts = new Date(raw).getTime();
  return Number.isNaN(ts) ? Number.NEGATIVE_INFINITY : ts;
}

function amountSortKey(invoice: VendorInvoiceStatusItem): number {
  const numeric = Number(invoice.amount ?? 0);
  return Number.isNaN(numeric) ? Number.NEGATIVE_INFINITY : numeric;
}

export function VendorInvoiceStatusList({ invoices }: VendorInvoiceStatusListProps) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortState>(null);

  const visibleInvoices = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? invoices.filter((invoice) => {
          const haystack = [
            invoice.vendor_invoice_number,
            invoice.worker_names,
            invoice.period_label,
            invoice.week_range,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return haystack.includes(q);
        })
      : invoices;

    if (!sort) return filtered;
    const sorted = [...filtered].sort((a, b) => {
      if (sort.field === 'invoice') {
        return (a.vendor_invoice_number ?? '').localeCompare(b.vendor_invoice_number ?? '');
      }
      if (sort.field === 'name') {
        const aKey = workerSortKey(a);
        const bKey = workerSortKey(b);
        if (!aKey && !bKey) return 0;
        if (!aKey) return 1;
        if (!bKey) return -1;
        return aKey.localeCompare(bKey);
      }
      if (sort.field === 'amount') {
        return amountSortKey(a) - amountSortKey(b);
      }
      return dateSortKey(a) - dateSortKey(b);
    });
    return sort.dir === 'desc' ? sorted.reverse() : sorted;
  }, [invoices, query, sort]);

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
    className,
  }: {
    field: SortField;
    children: React.ReactNode;
    align?: 'left' | 'right';
    className?: string;
  }) {
    const active = sort?.field === field;
    return (
      <th className={cn('px-3 py-2', align === 'right' && 'text-right', className)}>
        <button
          type="button"
          onClick={() => cycleSort(field)}
          aria-pressed={active}
          className={cn(
            'ax-label inline-flex items-center gap-1 transition-colors hover:text-foreground',
            align === 'right' && 'flex-row-reverse',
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
      {/* Toolbar: capped search + inline count on one line */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search invoice #, worker, or period…"
            className="pl-9 pr-9"
            aria-label="Search invoices"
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
          <span className="font-semibold text-foreground">{visibleInvoices.length}</span> of{' '}
          {invoices.length} invoices
        </p>
      </div>

      {/* Dense table — every sub-fact promoted to its own column */}
      <div className="overflow-hidden border border-border">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40">
              <tr className="text-left">
                <SortHeader field="invoice">Invoice</SortHeader>
                <th className="ax-label px-3 py-2">Status</th>
                <SortHeader field="name">Worker(s)</SortHeader>
                <th className="ax-label px-3 py-2">Period</th>
                <th className="ax-label px-3 py-2">Weeks</th>
                <th className="ax-label px-3 py-2 text-right">Hrs</th>
                <th className="ax-label px-3 py-2 text-right">Lines</th>
                <th className="ax-label px-3 py-2 text-right">Files</th>
                <SortHeader field="amount" align="right">
                  Amount
                </SortHeader>
                <SortHeader field="date">Submitted</SortHeader>
                <th className="ax-label px-3 py-2 text-right" aria-label="Actions" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visibleInvoices.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-3 py-6 text-center text-muted-foreground">
                    No matches. Try a different search term or clear the filter.
                  </td>
                </tr>
              ) : (
                visibleInvoices.map((invoice) => {
                  const totalHours =
                    invoice.total_hours !== null && invoice.total_hours !== undefined
                      ? Number(invoice.total_hours)
                      : null;
                  const needsAction =
                    invoice.status === 'EXCEPTION' || invoice.status === 'CORRECTION_NEEDED';
                  const detailHref = `/vendor/invoice-status/${encodeURIComponent(invoice.invoice_id)}`;

                  return (
                    <tr
                      key={invoice.invoice_id}
                      onClick={() => router.push(detailHref)}
                      className={cn(
                        'cursor-pointer transition-colors hover:bg-muted/40',
                        needsAction && 'bg-amber-50/40 dark:bg-amber-950/10',
                      )}
                    >
                      <td className="whitespace-nowrap px-3 py-2">
                        <Link
                          href={detailHref}
                          onClick={(e) => e.stopPropagation()}
                          className="font-mono font-medium text-primary hover:underline"
                          title={invoice.note ?? undefined}
                        >
                          {invoice.vendor_invoice_number}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span
                          className={cn(
                            'inline-flex items-center border px-2 py-0.5 text-[10px] font-medium',
                            statusChipTone(invoice.status),
                          )}
                        >
                          {formatVendorInvoiceStatus(invoice.status)}
                        </span>
                      </td>
                      <td
                        className="max-w-[14rem] truncate px-3 py-2 text-foreground"
                        title={invoice.worker_names ?? undefined}
                      >
                        {invoice.worker_names || <span className="text-muted-foreground/60">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                        {invoice.period_label ?? '—'}
                      </td>
                      <td
                        className="max-w-[12rem] truncate px-3 py-2 text-muted-foreground"
                        title={invoice.week_range ?? undefined}
                      >
                        {invoice.week_range || '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">
                        {totalHours !== null && totalHours > 0
                          ? Number.isInteger(totalHours)
                            ? totalHours
                            : totalHours.toFixed(1)
                          : '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">
                        {invoice.line_count > 0 ? invoice.line_count : '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">
                        {invoice.file_count > 0 ? invoice.file_count : '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums font-medium text-foreground">
                        {formatInvoiceAmount(invoice.amount)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">
                        {formatInvoiceStatusDate(invoice.submitted_at ?? invoice.invoice_date)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {needsAction ? (
                          <Button
                            asChild
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Link href={`${detailHref}/edit`}>Review &amp; correct</Link>
                          </Button>
                        ) : invoice.linked_ticket_id ? (
                          <Button
                            asChild
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Link
                              href={`/vendor/tickets/${encodeURIComponent(invoice.linked_ticket_id)}`}
                            >
                              Open ticket
                            </Link>
                          </Button>
                        ) : null}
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
