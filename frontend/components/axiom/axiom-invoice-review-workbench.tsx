'use client';

import Link from 'next/link';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronRight,
  FileText,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  User,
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
import { StatusBadge } from '@/components/common/StatusBadge';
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

function getInitials(name: string | null) {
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

function vendorPalette(name: string | null) {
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
        const res = await fetch('/api/axiom/notifications/invoice-review/read', {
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
    <div className="space-y-6">
      <Card className="p-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">
              {isHistoryMode ? 'Invoice History' : 'Review Queue'}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {isHistoryMode
                ? 'Processed, approved, and prior invoice records kept for reference.'
                : 'Invoices waiting for manual approval or exception review.'}
            </p>
          </div>
          <Button
            variant="ghost"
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

        <div className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_220px_220px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder={
                isHistoryMode
                  ? 'Search invoice history by invoice number, vendor, worker, invoice ID, or status'
                  : 'Search by invoice number, vendor, worker, invoice ID, or status'
              }
              className="pl-9"
            />
          </div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger>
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
            <SelectTrigger>
              <SelectValue placeholder="Sort by date" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="NEWEST">Newest first</SelectItem>
              <SelectItem value="OLDEST">Oldest first</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {isLoadingPending && pendingInvoices.length === 0 && !pendingError && (
          <div className="mt-4 flex items-center justify-center py-8 text-sm text-muted-foreground">
            <Loader2 className="mr-2 size-4 animate-spin" />
            Loading...
          </div>
        )}

        {!isLoadingPending && pendingError && (
          <div className="mt-4 rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {pendingError}
          </div>
        )}

        {!isLoadingPending && !pendingError && pendingInvoices.length === 0 && (
          <div className="mt-4 flex flex-col items-center justify-center py-8 text-center">
            <CheckCircle2 className="size-8 text-green-500" />
            <p className="mt-2 text-sm font-medium text-foreground">
              {isHistoryMode ? 'No invoice history yet' : 'All clear'}
            </p>
            <p className="text-xs text-muted-foreground">
              {isHistoryMode
                ? 'Processed and historical invoices will appear here.'
                : 'No invoices need attention right now.'}
            </p>
          </div>
        )}

        {!isLoadingPending && !pendingError && pendingInvoices.length > 0 && filteredPendingInvoices.length === 0 && (
          <div className="mt-4 rounded-2xl border border-border bg-card/40 px-4 py-6 text-center">
            <p className="text-sm font-medium text-foreground">No invoices match the current filters.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Adjust the search text or status filter to see more results.
            </p>
          </div>
        )}

        {!pendingError && filteredPendingInvoices.length > 0 && (
          <>
            <p className="mt-4 text-xs text-muted-foreground">
              {filteredPendingInvoices.length === pendingInvoices.length
                ? `${pendingInvoices.length} invoice${pendingInvoices.length === 1 ? '' : 's'}`
                : `${filteredPendingInvoices.length} of ${pendingInvoices.length} invoices`}
            </p>
            <div className="mt-2 space-y-2">
              {filteredPendingInvoices.map((inv) => (
                <Link
                  key={inv.invoice_id}
                  href={`/axiom/invoice-review/${encodeURIComponent(inv.invoice_id)}`}
                  className="group block"
                >
                  <div className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-card/40 p-4 transition-all hover:border-primary/30 hover:bg-card hover:shadow-sm sm:flex-row sm:items-center sm:gap-4">
                    {/* Avatar */}
                    <div
                      className={`flex size-11 shrink-0 items-center justify-center rounded-xl text-sm font-semibold ${vendorPalette(inv.vendor_name)}`}
                      aria-hidden
                    >
                      {getInitials(inv.vendor_name)}
                    </div>

                    {/* Primary info */}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="inline-flex items-center gap-1.5 truncate text-sm font-semibold text-foreground">
                          <FileText className="size-3.5 shrink-0 text-muted-foreground/70" />
                          {inv.vendor_invoice_number}
                        </p>
                        <StatusBadge
                          status={mapVendorInvoiceStatusTone(inv.status)}
                          label={formatVendorInvoiceStatus(inv.status)}
                          size="sm"
                        />
                        {inv.exception_count > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-400">
                            <AlertTriangle className="size-2.5" />
                            {inv.exception_count}{' '}
                            exception{inv.exception_count !== 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs font-medium text-muted-foreground">
                        {inv.vendor_name ?? 'Unknown vendor'}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {inv.worker_names && (
                          <>
                            <span className="inline-flex max-w-[20rem] items-center gap-1 truncate">
                              <User className="size-3" />
                              {inv.worker_names}
                            </span>
                            <span className="text-muted-foreground/40">•</span>
                          </>
                        )}
                        <span className="inline-flex items-center gap-1">
                          <Layers className="size-3" />
                          {inv.line_count} line
                          {inv.line_count !== 1 ? 's' : ''}
                        </span>
                        {inv.submitted_at && (
                          <>
                            <span className="text-muted-foreground/40">•</span>
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="size-3" />
                              {new Date(inv.submitted_at).toLocaleDateString()}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Amount + chevron */}
                    <div className="flex shrink-0 items-center gap-3 sm:gap-4">
                      <div className="text-right">
                        <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/70">
                          Total
                        </p>
                        <p className="text-sm font-semibold text-foreground">
                          {formatAmount(inv.total_amount)}
                        </p>
                      </div>
                      <ChevronRight className="size-4 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
