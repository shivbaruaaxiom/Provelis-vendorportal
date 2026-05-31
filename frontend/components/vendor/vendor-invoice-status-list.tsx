'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDownAZ,
  ArrowDownWideNarrow,
  ArrowUpAZ,
  ArrowUpWideNarrow,
  CalendarDays,
  ChevronRight,
  Clock,
  FileText,
  Paperclip,
  Search,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  formatInvoiceAmount,
  formatInvoiceStatusDate,
  formatVendorInvoiceStatus,
  mapVendorInvoiceStatusTone,
} from '@/lib/vendor-invoice-status';
import type { VendorInvoiceStatusItem } from '@/features/invoices/vendor/types';

type SortField = 'name' | 'date';
type SortState = { field: SortField; dir: 'asc' | 'desc' } | null;

interface VendorInvoiceStatusListProps {
  invoices: VendorInvoiceStatusItem[];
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

export function VendorInvoiceStatusList({ invoices }: VendorInvoiceStatusListProps) {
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
      if (sort.field === 'name') {
        const aKey = workerSortKey(a);
        const bKey = workerSortKey(b);
        if (!aKey && !bKey) return 0;
        if (!aKey) return 1;
        if (!bKey) return -1;
        return aKey.localeCompare(bKey);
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

  const nameActive = sort?.field === 'name';
  const dateActive = sort?.field === 'date';
  const nameLabel = nameActive
    ? sort?.dir === 'asc'
      ? 'Name: A → Z'
      : 'Name: Z → A'
    : 'Sort by name';
  const dateLabel = dateActive
    ? sort?.dir === 'asc'
      ? 'Date: oldest first'
      : 'Date: newest first'
    : 'Sort by date';
  const NameIcon = nameActive && sort?.dir === 'desc' ? ArrowUpAZ : ArrowDownAZ;
  const DateIcon = dateActive && sort?.dir === 'desc' ? ArrowDownWideNarrow : ArrowUpWideNarrow;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by invoice #, worker, or period…"
            className="pl-9 pr-9"
            aria-label="Search invoices"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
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
          >
            <NameIcon className="mr-2 h-4 w-4" />
            {nameLabel}
          </Button>
          <Button
            type="button"
            variant={dateActive ? 'default' : 'outline'}
            size="sm"
            onClick={() => cycleSort('date')}
            aria-pressed={dateActive}
          >
            <DateIcon className="mr-2 h-4 w-4" />
            {dateLabel}
          </Button>
          <p className="text-xs text-muted-foreground">
            {visibleInvoices.length} of {invoices.length}
          </p>
        </div>
      </div>

      {visibleInvoices.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-medium text-foreground">No matches</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Try a different search term or clear the filter.
          </p>
        </Card>
      ) : (
        <div className="grid gap-3">
          {visibleInvoices.map((invoice) => {
            const totalHours =
              invoice.total_hours !== null && invoice.total_hours !== undefined
                ? Number(invoice.total_hours)
                : null;
            const needsAction =
              invoice.status === 'EXCEPTION' || invoice.status === 'CORRECTION_NEEDED';

            return (
              <Card
                key={invoice.invoice_id}
                className={`group relative overflow-hidden p-0 transition-all hover:shadow-md ${
                  needsAction ? 'border-amber-200' : ''
                }`}
              >
                <div
                  className={`absolute inset-y-0 left-0 w-1 ${
                    needsAction
                      ? 'bg-amber-400'
                      : invoice.status === 'QB_CREATED' || invoice.status === 'PAID'
                        ? 'bg-emerald-400'
                        : 'bg-sky-400'
                  }`}
                  aria-hidden
                />

                <Link
                  href={`/vendor/invoice-status/${encodeURIComponent(invoice.invoice_id)}`}
                  className="absolute inset-0 z-0"
                  aria-label={`Open invoice ${invoice.vendor_invoice_number}`}
                />

                <div className="relative z-10 pointer-events-none p-5 pl-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-base font-semibold text-foreground">
                          {invoice.vendor_invoice_number}
                        </p>
                        <StatusBadge
                          status={mapVendorInvoiceStatusTone(invoice.status)}
                          label={formatVendorInvoiceStatus(invoice.status)}
                          size="sm"
                        />
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {invoice.period_label ?? 'N/A'} &middot; Submitted{' '}
                        {formatInvoiceStatusDate(invoice.submitted_at ?? invoice.invoice_date)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <p className="text-lg font-semibold text-foreground">
                        {formatInvoiceAmount(invoice.amount)}
                      </p>
                      <ChevronRight className="h-4 w-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                    {invoice.worker_names && (
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5" />
                        {invoice.worker_names}
                      </span>
                    )}
                    {invoice.line_count > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5" />
                        {invoice.line_count} line{invoice.line_count !== 1 ? 's' : ''}
                      </span>
                    )}
                    {totalHours !== null && totalHours > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5" />
                        {Number.isInteger(totalHours) ? totalHours : totalHours.toFixed(1)} hrs
                      </span>
                    )}
                    {invoice.file_count > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <Paperclip className="h-3.5 w-3.5" />
                        {invoice.file_count} file{invoice.file_count !== 1 ? 's' : ''}
                      </span>
                    )}
                    {invoice.week_range && (
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarDays className="h-3.5 w-3.5" />
                        {invoice.week_range}
                      </span>
                    )}
                  </div>

                  {invoice.note && (
                    <p className="mt-3 text-xs text-muted-foreground line-clamp-2">{invoice.note}</p>
                  )}

                  {(needsAction || invoice.linked_ticket_id) && (
                    <div className="pointer-events-auto relative z-20 mt-4 flex flex-wrap gap-2">
                      {needsAction && (
                        <Button asChild size="sm">
                          <Link
                            href={`/vendor/invoice-status/${encodeURIComponent(invoice.invoice_id)}/edit`}
                          >
                            Review and correct
                          </Link>
                        </Button>
                      )}
                      {invoice.linked_ticket_id ? (
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/vendor/tickets/${encodeURIComponent(invoice.linked_ticket_id)}`}>
                            Open ticket
                          </Link>
                        </Button>
                      ) : needsAction ? (
                        <Button asChild size="sm" variant="outline">
                          <Link
                            href={`/vendor/tickets?invoiceId=${encodeURIComponent(invoice.invoice_id)}&invoiceNumber=${encodeURIComponent(invoice.vendor_invoice_number)}`}
                          >
                            Create ticket
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
