'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Calendar,
  Check,
  ChevronRight,
  ChevronsUpDown,
  CircleDollarSign,
  FileText,
  Layers,
  ReceiptText,
  Search,
  Wallet,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PaginationFooter } from '@/components/common/PaginationFooter';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { StatusBadge } from '@/components/common/StatusBadge';
import { QuickbooksSyncButton } from '@/components/quickbooks/QuickbooksSyncButton';
import { invalidateAxiomBillList } from '@/features/bills/axiom/invalidation';
import { useAxiomBills } from '@/features/bills/axiom/hooks/use-axiom-bills';
import type { AxiomBillListItem } from '@/features/bills/axiom/types';
import {
  formatVendorInvoiceStatus,
  mapVendorInvoiceStatusTone,
} from '@/lib/vendor-invoice-status';

function toNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const numeric = typeof value === 'string' ? Number(value) : value;
  return Number.isNaN(numeric) ? 0 : numeric;
}

function formatAmount(
  value: string | number | null | undefined,
  currencyCode = 'USD',
) {
  if (value === null || value === undefined) return 'N/A';
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (Number.isNaN(numeric)) return String(value);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currencyCode || 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numeric);
}

function formatDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString();
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : null;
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

function formatEnvironmentLabel(environment: string | null) {
  if (!environment) return 'Unscoped';
  return environment.charAt(0).toUpperCase() + environment.slice(1).toLowerCase();
}

const BILL_PAYMENT_STATUS_ORDER = [
  'OPEN',
  'PARTIAL',
  'OVERDUE',
  'PAID',
  'VOIDED',
] as const;

const BILL_PAYMENT_STATUS_LABEL: Record<string, string> = {
  OPEN: 'Open',
  PARTIAL: 'Partial',
  OVERDUE: 'Overdue',
  PAID: 'Paid',
  VOIDED: 'Voided',
};

function formatPaymentStatus(status: string) {
  return BILL_PAYMENT_STATUS_LABEL[status] ?? status;
}

function statusDotClass(status: string) {
  switch (status) {
    case 'PAID':
      return 'bg-emerald-500';
    case 'PARTIAL':
      return 'bg-sky-500';
    case 'OVERDUE':
      return 'bg-red-500';
    case 'VOIDED':
      return 'bg-muted-foreground';
    case 'OPEN':
    default:
      return 'bg-amber-500';
  }
}

function paymentStatusTone(status: string) {
  switch (status) {
    case 'PAID':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-400';
    case 'PARTIAL':
      return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-400';
    case 'OVERDUE':
      return 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-400';
    case 'VOIDED':
      return 'border-border bg-muted text-muted-foreground';
    case 'OPEN':
    default:
      return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-400';
  }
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

function SummaryStat({
  label,
  value,
  icon,
  accent,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  accent?: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border/60 bg-card px-4 py-3">
      <div
        className={`flex size-10 items-center justify-center rounded-xl ${accent ?? 'bg-primary/10 text-primary'}`}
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
      </div>
    </div>
  );
}

function BillRow({ bill }: { bill: AxiomBillListItem }) {
  const total = toNumber(bill.total_amount);
  const open = toNumber(bill.balance_amount);
  const isOpen = open > 0.001;
  const paidRatio = total > 0 ? Math.min(1, (total - open) / total) : 0;
  const currency = bill.currency_code ?? 'USD';
  const dateLabel = formatDate(bill.txn_date);

  return (
    <Link
      href={`/axiom/bills/${encodeURIComponent(bill.qb_bill_id)}`}
      className="group block"
    >
      <div className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-card/40 p-4 transition-all hover:border-primary/30 hover:bg-card hover:shadow-sm sm:flex-row sm:items-center sm:gap-4">
        {/* Avatar */}
        <div
          className={`flex size-11 shrink-0 items-center justify-center rounded-xl text-sm font-semibold ${vendorPalette(bill.vendor_name)}`}
          aria-hidden
        >
          {getInitials(bill.vendor_name)}
        </div>

        {/* Primary info */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="inline-flex items-center gap-1.5 truncate text-sm font-semibold text-foreground">
              <FileText className="size-3.5 shrink-0 text-muted-foreground/70" />
              {bill.vendor_invoice_number ||
                bill.doc_number ||
                bill.qb_bill_id}
            </p>
            <StatusBadge
              status={mapVendorInvoiceStatusTone(bill.status)}
              label={formatVendorInvoiceStatus(bill.status)}
              size="sm"
            />
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${paymentStatusTone(bill.payment_status)}`}
            >
              {formatPaymentStatus(bill.payment_status)}
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs font-medium text-muted-foreground">
            {bill.vendor_name ?? 'Unknown vendor'}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {bill.doc_number &&
              bill.doc_number !== bill.vendor_invoice_number && (
                <>
                  <span className="inline-flex items-center gap-1">
                    <ReceiptText className="size-3" />
                    Bill {bill.doc_number}
                  </span>
                  <span className="text-muted-foreground/40">•</span>
                </>
              )}
            <span className="inline-flex items-center gap-1">
              <Layers className="size-3" />
              {bill.line_count} line{bill.line_count !== 1 ? 's' : ''}
            </span>
            {dateLabel && (
              <>
                <span className="text-muted-foreground/40">•</span>
                <span className="inline-flex items-center gap-1">
                  <Calendar className="size-3" />
                  {dateLabel}
                </span>
              </>
            )}
            {bill.qb_environment && (
              <>
                <span className="text-muted-foreground/40">•</span>
                <span className="inline-flex items-center gap-1">
                  <Building2 className="size-3" />
                  {formatEnvironmentLabel(bill.qb_environment)}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Amount */}
        <div className="flex shrink-0 items-center gap-3 sm:gap-4">
          <div className="text-right">
            <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/70">
              Total
            </p>
            <p className="text-sm font-semibold text-foreground">
              {formatAmount(bill.total_amount, currency)}
            </p>
            {total > 0 && (
              <div
                className="mt-1.5 h-1 w-24 overflow-hidden rounded-full bg-muted"
                aria-hidden
              >
                <div
                  className={`h-full transition-all ${
                    isOpen ? 'bg-amber-400' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.max(paidRatio, isOpen ? 0 : 1) * 100}%` }}
                />
              </div>
            )}
          </div>
          <div className="text-right">
            <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/70">
              {isOpen ? 'Open' : 'Status'}
            </p>
            <p
              className={`text-sm font-semibold ${
                isOpen
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {isOpen ? formatAmount(bill.balance_amount, currency) : 'Paid'}
            </p>
          </div>
          <ChevronRight className="size-4 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
        </div>
      </div>
    </Link>
  );
}

const BILL_ENVIRONMENT_FILTER_STORAGE_KEY = 'axiom-bills-environment-filter';
const BILL_STATUS_FILTER_STORAGE_KEY = 'axiom-bills-payment-status-filter';

function getInitialBillEnvironmentFilter() {
  if (typeof window === 'undefined') return 'all';
  return (
    window.localStorage.getItem(BILL_ENVIRONMENT_FILTER_STORAGE_KEY) || 'all'
  );
}

function getInitialBillStatusFilter(): string[] {
  if (typeof window === 'undefined') return [];
  const raw = window.localStorage.getItem(BILL_STATUS_FILTER_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is string => typeof v === 'string');
    }
  } catch {
    // fall through — legacy single-value strings just become empty
  }
  return [];
}

export function AxiomBillsPageClient() {
  const queryClient = useQueryClient();
  const { data: bills, error, isPending, isFetching } = useAxiomBills();
  const errorMessage = getErrorMessage(error);
  const isInitialLoading = isPending && !bills;
  const resolvedBills = useMemo(() => bills ?? [], [bills]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(getInitialBillStatusFilter);
  const [statusOpen, setStatusOpen] = useState(false);
  const [environmentFilter, setEnvironmentFilter] = useState(
    getInitialBillEnvironmentFilter,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
      BILL_ENVIRONMENT_FILTER_STORAGE_KEY,
      environmentFilter,
    );
  }, [environmentFilter]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
      BILL_STATUS_FILTER_STORAGE_KEY,
      JSON.stringify(statusFilter),
    );
  }, [statusFilter]);

  function toggleStatusFilter(value: string) {
    setStatusFilter((prev) =>
      prev.includes(value)
        ? prev.filter((v) => v !== value)
        : [...prev, value],
    );
  }

  const statusOptions = useMemo(() => {
    const present = new Set(resolvedBills.map((b) => b.payment_status));
    return BILL_PAYMENT_STATUS_ORDER.filter((s) => present.has(s));
  }, [resolvedBills]);

  const environmentOptions = useMemo(() => {
    const set = new Set(
      resolvedBills.map((b) => b.qb_environment ?? 'unscoped'),
    );
    return Array.from(set).sort((a, b) => {
      if (a === 'production') return -1;
      if (b === 'production') return 1;
      if (a === 'sandbox') return -1;
      if (b === 'sandbox') return 1;
      return a.localeCompare(b);
    });
  }, [resolvedBills]);

  const filtered = useMemo(() => {
    return resolvedBills.filter((b) => {
      if (statusFilter.length > 0 && !statusFilter.includes(b.payment_status))
        return false;
      const env = b.qb_environment ?? 'unscoped';
      if (environmentFilter !== 'all' && env !== environmentFilter) return false;
      if (!search) return true;
      const q = search.toLowerCase();
      return (
        b.vendor_name?.toLowerCase().includes(q) ||
        b.doc_number?.toLowerCase().includes(q) ||
        b.qb_bill_id.toLowerCase().includes(q) ||
        b.vendor_invoice_number?.toLowerCase().includes(q)
      );
    });
  }, [resolvedBills, search, statusFilter, environmentFilter]);

  const [pageSize, setPageSize] = useState(20);
  const [currentPage, setCurrentPage] = useState(1);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pageEnd = Math.min(pageStart + pageSize, filtered.length);
  const paginated = filtered.slice(pageStart, pageEnd);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, environmentFilter, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const scopedBills = useMemo(() => {
    return resolvedBills.filter((b) => {
      if (statusFilter.length > 0 && !statusFilter.includes(b.payment_status))
        return false;
      const env = b.qb_environment ?? 'unscoped';
      if (environmentFilter !== 'all' && env !== environmentFilter) return false;
      return true;
    });
  }, [resolvedBills, statusFilter, environmentFilter]);

  const totals = useMemo(() => {
    let total = 0;
    let open = 0;
    let openCount = 0;
    let currency: string | null = null;
    for (const b of scopedBills) {
      total += toNumber(b.total_amount);
      const balance = toNumber(b.balance_amount);
      open += balance;
      if (balance > 0.001) openCount += 1;
      if (!currency && b.currency_code) currency = b.currency_code;
    }
    return {
      total,
      open,
      openCount,
      currency: currency ?? 'USD',
    };
  }, [scopedBills]);

  return (
    <div className="space-y-6">
      <section>
        <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">
          Axiom Billing
        </p>
        <div className="mt-2 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <h1 className="text-3xl font-semibold text-foreground">Bills</h1>
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
              Review QuickBooks bills created from approved invoices and open the
              linked invoice when needed.
            </p>
            {isFetching ? (
              <p className="mt-2 text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
                Refreshing
              </p>
            ) : null}
          </div>
          <QuickbooksSyncButton
            endpoint="/api/internal/quickbooks/sync/bills"
            idleLabel="Sync Bills"
            loadingLabel="Syncing Bills..."
            successLabel="Bill sync completed"
            onSuccess={() => invalidateAxiomBillList(queryClient)}
          />
        </div>
      </section>

      {/* Summary stats */}
      {!isInitialLoading && !errorMessage && resolvedBills.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryStat
            label="Total bills"
            value={String(scopedBills.length)}
            icon={<ReceiptText className="size-5" />}
          />
          <SummaryStat
            label="Open bills"
            value={String(totals.openCount)}
            icon={<Wallet className="size-5" />}
            accent="bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
          />
          <SummaryStat
            label="Total amount"
            value={formatAmount(totals.total, totals.currency)}
            icon={<CircleDollarSign className="size-5" />}
            accent="bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-400"
          />
          <SummaryStat
            label="Open balance"
            value={formatAmount(totals.open, totals.currency)}
            icon={<CircleDollarSign className="size-5" />}
            accent={
              totals.open > 0.001
                ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
            }
          />
        </div>
      ) : null}

      {/* Search + filter */}
      {!isInitialLoading && !errorMessage && resolvedBills.length > 0 ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-col gap-3 sm:max-w-3xl sm:flex-row">
            <div className="relative flex-1 sm:min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search bills, vendors, invoices..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <Popover open={statusOpen} onOpenChange={setStatusOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  role="combobox"
                  aria-expanded={statusOpen}
                  aria-label="Filter by payment status"
                  className="w-full justify-between font-normal sm:w-56"
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    {statusFilter.length === 0 ? (
                      <span className="truncate">All payment states</span>
                    ) : statusFilter.length === 1 ? (
                      <>
                        <span
                          className={cn(
                            'inline-block size-2 shrink-0 rounded-full',
                            statusDotClass(statusFilter[0]),
                          )}
                        />
                        <span className="truncate">
                          {formatPaymentStatus(statusFilter[0])}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="inline-flex shrink-0 items-center rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                          {statusFilter.length}
                        </span>
                        <span className="truncate text-xs text-muted-foreground">
                          {statusFilter
                            .map((s) => formatPaymentStatus(s))
                            .join(', ')}
                        </span>
                      </>
                    )}
                  </span>
                  <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                className="w-[--radix-popover-trigger-width] p-0"
                align="start"
              >
                <Command>
                  <CommandInput placeholder="Search status..." />
                  <CommandList>
                    <CommandEmpty>No status found.</CommandEmpty>
                    <CommandGroup>
                      {statusOptions.map((status) => {
                        const selected = statusFilter.includes(status);
                        return (
                          <CommandItem
                            key={status}
                            value={formatPaymentStatus(status)}
                            onSelect={() => toggleStatusFilter(status)}
                          >
                            <div
                              className={cn(
                                'mr-2 flex size-4 items-center justify-center rounded-sm border',
                                selected
                                  ? 'border-primary bg-primary text-primary-foreground'
                                  : 'border-input',
                              )}
                            >
                              {selected && <Check className="size-3" />}
                            </div>
                            <span
                              className={cn(
                                'mr-2 inline-block size-2 rounded-full',
                                statusDotClass(status),
                              )}
                            />
                            {formatPaymentStatus(status)}
                          </CommandItem>
                        );
                      })}
                    </CommandGroup>
                    {statusFilter.length > 0 && (
                      <CommandGroup>
                        <CommandItem
                          value="__clear__"
                          onSelect={() => {
                            setStatusFilter([]);
                            setStatusOpen(false);
                          }}
                          className="justify-center text-xs text-muted-foreground"
                        >
                          Clear selection
                        </CommandItem>
                      </CommandGroup>
                    )}
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            <Select
              value={environmentFilter}
              onValueChange={setEnvironmentFilter}
            >
              <SelectTrigger
                className="w-full sm:w-40"
                aria-label="Filter by QuickBooks environment"
              >
                <SelectValue placeholder="Environment" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All environments</SelectItem>
                {environmentOptions.map((env) => (
                  <SelectItem key={env} value={env}>
                    {formatEnvironmentLabel(env)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p className="text-sm text-muted-foreground">
            {(search || statusFilter.length > 0 || environmentFilter !== 'all') &&
            filtered.length !== resolvedBills.length
              ? `${filtered.length} of ${resolvedBills.length} bills`
              : `${resolvedBills.length} bill${resolvedBills.length === 1 ? '' : 's'}`}
          </p>
        </div>
      ) : null}

      {/* Body */}
      {isInitialLoading ? (
        <Card className="py-12 text-center text-sm text-muted-foreground">
          Loading bills...
        </Card>
      ) : null}

      {!isInitialLoading && errorMessage ? (
        <Card className="border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {errorMessage}
        </Card>
      ) : null}

      {!isInitialLoading && !errorMessage && resolvedBills.length === 0 ? (
        <Card className="flex flex-col items-center justify-center py-12 text-center">
          <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-muted">
            <ReceiptText className="size-6 text-muted-foreground" />
          </div>
          <p className="text-sm font-medium text-foreground">No bills found</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Bills will appear here after invoice approval creates them.
          </p>
        </Card>
      ) : null}

      {!isInitialLoading && !errorMessage && resolvedBills.length > 0 ? (
        filtered.length === 0 ? (
          <Card className="flex flex-col items-center justify-center py-12 text-center">
            <Building2 className="mb-3 size-10 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">
              No bills match your filters.
            </p>
          </Card>
        ) : (
          <>
            <div className="space-y-2">
              {paginated.map((bill) => (
                <BillRow key={bill.qb_bill_id} bill={bill} />
              ))}
            </div>
            <PaginationFooter
              page={safePage}
              totalPages={totalPages}
              pageSize={pageSize}
              totalCount={filtered.length}
              rangeStart={pageStart + 1}
              rangeEnd={pageEnd}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[10, 20, 50, 100]}
              itemLabel="bill"
            />
          </>
        )
      ) : null}
    </div>
  );
}
