'use client';

import { withBasePath } from '@/lib/base-path';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { formatVendorInvoiceStatus, mapVendorInvoiceStatusTone } from '@/lib/vendor-invoice-status';
import { useNotifications } from '@/lib/notifications-context';

interface PendingInvoice {
  invoice_id: string;
  vendor_invoice_number: string;
  vendor_name: string | null;
  status: string;
  total_amount: number | string | null;
  submitted_at: string | null;
  line_count: number;
  exception_count: number;
  worker_names: string | null;
}

interface AxiomInvoiceReviewWorkbenchProps {
  initialPendingInvoices?: PendingInvoice[];
  initialPendingError?: string | null;
  mode?: 'review' | 'history';
}

const STATUS_FILTER_OPTIONS = [
  'EXCEPTION',
  'CORRECTION_NEEDED',
  'SUBMITTED',
  'UNDER_VALIDATION',
  'VALIDATED',
  'QB_CREATED',
  'SENT_TO_QB',
  'SCHEDULED',
  'APPROVED_AWAITING_CLIENT_PAYMENT',
  'PARTIALLY_PAYABLE',
  'PAYABLE',
  'PARTIALLY_PAID',
  'PAID',
  'CLOSED',
  'REJECTED',
  'DRAFT',
] as const;

function formatAmount(value: number | string | null | undefined) {
  if (value === null || value === undefined) return 'N/A';
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (Number.isNaN(num)) return 'N/A';
  return `$${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatSubmittedDate(value: string | null) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString();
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

export function AxiomInvoiceReviewWorkbench({
  initialPendingInvoices = [],
  initialPendingError = null,
  mode = 'review',
}: AxiomInvoiceReviewWorkbenchProps) {
  const router = useRouter();
  const { refreshInvoiceReviewCount, decrementCount } = useNotifications();
  const [isRefreshingPending, startRefreshingPending] = useTransition();
  const [pendingInvoices, setPendingInvoices] = useState<PendingInvoice[]>(initialPendingInvoices);
  const [pendingError, setPendingError] = useState<string | null>(initialPendingError);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dateSortOrder, setDateSortOrder] = useState<'NEWEST' | 'OLDEST'>('NEWEST');

  useEffect(() => {
    setPendingInvoices(initialPendingInvoices);
    setPendingError(initialPendingError);
  }, [initialPendingError, initialPendingInvoices]);

  useEffect(() => {
    if (mode !== 'review') {
      return;
    }

    let cancelled = false;

    async function markInvoiceReviewNotificationsRead() {
      let updatedCount = 0;
      try {
        const res = await fetch(withBasePath('/api/axiom/notifications/invoice-review/read'), {
          method: 'POST',
        });
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as { updated_count?: number };
          if (typeof data.updated_count === 'number') {
            updatedCount = data.updated_count;
          }
        }
      } catch {
        return;
      }

      if (!cancelled) {
        if (updatedCount > 0) {
          decrementCount(updatedCount);
        }
        await refreshInvoiceReviewCount();
      }
    }

    void markInvoiceReviewNotificationsRead();

    return () => {
      cancelled = true;
    };
  }, [decrementCount, mode, refreshInvoiceReviewCount]);

  const isLoadingPending = isRefreshingPending;
  const isHistoryMode = mode === 'history';
  const normalizedSearchTerm = searchTerm.trim().toLowerCase();
  const filteredPendingInvoices = [...pendingInvoices]
    .filter((invoice) => {
      const matchesStatus = statusFilter === 'ALL' || invoice.status === statusFilter;
      if (!matchesStatus) {
        return false;
      }

      if (!normalizedSearchTerm) {
        return true;
      }

      const searchableValues = [
        invoice.vendor_invoice_number,
        invoice.vendor_name,
        invoice.worker_names,
        invoice.invoice_id,
        invoice.status,
      ];

      return searchableValues.some((value) =>
        (value ?? '').toString().toLowerCase().includes(normalizedSearchTerm)
      );
    })
    .sort((left, right) => {
      const leftTime = left.submitted_at ? new Date(left.submitted_at).getTime() : 0;
      const rightTime = right.submitted_at ? new Date(right.submitted_at).getTime() : 0;

      if (dateSortOrder === 'OLDEST') {
        return leftTime - rightTime;
      }
      return rightTime - leftTime;
    });

  return (
    <div className="space-y-3">
      <Card className="p-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder={
                  isHistoryMode
                    ? 'Search history (invoice #, vendor, worker, ID, status)'
                    : 'Search (invoice #, vendor, worker, ID, status)'
                }
                className="pl-9"
              />
            </div>
            {!pendingError && filteredPendingInvoices.length > 0 ? (
              <p className="hidden whitespace-nowrap text-xs text-muted-foreground sm:block">
                {filteredPendingInvoices.length === pendingInvoices.length
                  ? `${pendingInvoices.length} invoice${pendingInvoices.length === 1 ? '' : 's'}`
                  : `${filteredPendingInvoices.length} of ${pendingInvoices.length}`}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-40">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All statuses</SelectItem>
                {STATUS_FILTER_OPTIONS.map((status) => (
                  <SelectItem key={status} value={status}>
                    {formatVendorInvoiceStatus(status)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={dateSortOrder}
              onValueChange={(value: 'NEWEST' | 'OLDEST') => setDateSortOrder(value)}
            >
              <SelectTrigger className="w-36">
                <SelectValue placeholder="Sort by date" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NEWEST">Newest first</SelectItem>
                <SelectItem value="OLDEST">Oldest first</SelectItem>
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                startRefreshingPending(() => {
                  if (!isHistoryMode) {
                    void refreshInvoiceReviewCount();
                  }
                  router.refresh();
                });
              }}
              disabled={isLoadingPending}
            >
              <RefreshCw className={`mr-1.5 size-3.5 ${isLoadingPending ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </div>

        {isLoadingPending && pendingInvoices.length === 0 && !pendingError && (
          <div className="mt-4 flex items-center justify-center py-8 text-sm text-muted-foreground">
            <Loader2 className="mr-2 size-4 animate-spin" />
            Loading...
          </div>
        )}

        {!isLoadingPending && pendingError && (
          <p className="mt-3 border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {pendingError}
          </p>
        )}

        {!isLoadingPending && !pendingError && pendingInvoices.length === 0 && (
          <p className="mt-3 border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">
              {isHistoryMode ? 'No invoice history yet.' : 'All clear.'}
            </span>{' '}
            {isHistoryMode
              ? 'Processed and historical invoices will appear here.'
              : 'No invoices need attention right now.'}
          </p>
        )}

        {!isLoadingPending && !pendingError && pendingInvoices.length > 0 && filteredPendingInvoices.length === 0 && (
          <p className="mt-3 border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">No invoices match the current filters.</span>{' '}
            Adjust the search text or status filter to see more results.
          </p>
        )}

        {!pendingError && filteredPendingInvoices.length > 0 && (
          <>
            <div className="mt-3 overflow-hidden border border-border">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40">
                    <tr className="[&_th]:px-4 [&_th]:py-2.5 [&_th]:text-left">
                      <th className="ax-label">Invoice</th>
                      <th className="ax-label">Vendor</th>
                      <th className="ax-label">Workers</th>
                      <th className="ax-label">Lines</th>
                      <th className="ax-label">Submitted</th>
                      <th className="ax-label">Status</th>
                      <th className="ax-label text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredPendingInvoices.map((inv) => (
                      <tr
                        key={inv.invoice_id}
                        onClick={() =>
                          router.push(`/axiom/invoice-review/${encodeURIComponent(inv.invoice_id)}`)
                        }
                        className="cursor-pointer transition-colors hover:bg-muted/40 [&_td]:px-4 [&_td]:py-3"
                      >
                        <td className="whitespace-nowrap font-mono font-medium text-primary">
                          {inv.vendor_invoice_number}
                        </td>
                        <td className="text-foreground">{inv.vendor_name ?? 'Unknown vendor'}</td>
                        <td className="max-w-[16rem] truncate text-muted-foreground">
                          {inv.worker_names ?? '—'}
                        </td>
                        <td className="tabular-nums text-muted-foreground">{inv.line_count}</td>
                        <td className="whitespace-nowrap text-muted-foreground">
                          {formatSubmittedDate(inv.submitted_at)}
                        </td>
                        <td>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                'inline-flex items-center border px-2 py-0.5 text-[10px] font-medium',
                                statusChipTone(inv.status),
                              )}
                            >
                              {formatVendorInvoiceStatus(inv.status)}
                            </span>
                            {inv.exception_count > 0 && (
                              <span className="inline-flex items-center gap-1 border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                                <AlertTriangle className="size-2.5" />
                                {inv.exception_count}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap text-right font-mono tabular-nums text-foreground">
                          {formatAmount(inv.total_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
