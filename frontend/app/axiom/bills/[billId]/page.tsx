import Link from 'next/link';
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Calendar,
  CalendarClock,
  CircleDollarSign,
  ExternalLink,
  FileText,
  Hash,
  Layers,
  ReceiptText,
  StickyNote,
  User,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/common/StatusBadge';
import { fetchBackendFromServer } from '@/lib/server-backend';
import {
  redirectIfUnauthorizedResponse,
  requireAuthToken,
} from '@/lib/server-session';
import {
  formatVendorInvoiceStatus,
  mapVendorInvoiceStatusTone,
} from '@/lib/vendor-invoice-status';

interface AxiomBillDetailLineItem {
  qb_bill_line_id: string;
  candidate_name: string | null;
  week_start: string | null;
  week_end: string | null;
  hours_billed: string | number | null;
  pay_rate: string | number | null;
  line_amount: string | number | null;
  qb_po_line_id: string | null;
  description: string | null;
}

interface AxiomBillDetailResponse {
  qb_bill_id: string;
  invoice_id: string | null;
  vendor_invoice_number: string | null;
  vendor_name: string | null;
  doc_number: string | null;
  status: string;
  txn_date: string | null;
  due_date: string | null;
  total_amount: string | number | null;
  qb_total_tax: string | number | null;
  balance_amount: string | number | null;
  currency_code: string | null;
  private_note: string | null;
  memo: string | null;
  qb_environment?: string | null;
  qb_created_at: string | null;
  qb_last_updated_at: string | null;
  line_count: number;
  lines: AxiomBillDetailLineItem[];
}

interface AxiomBillDetailPageProps {
  params: Promise<{ billId: string }>;
}

function toNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const n = typeof value === 'string' ? Number(value) : value;
  return Number.isNaN(n) ? 0 : n;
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

function formatDate(value: string | null | undefined) {
  if (!value) return 'N/A';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString();
}

function formatEnvironmentLabel(environment: string | null | undefined) {
  if (!environment) return null;
  return environment.charAt(0).toUpperCase() + environment.slice(1).toLowerCase();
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

type PaymentStatus = 'PAID' | 'PARTIAL' | 'OPEN' | 'OVERDUE' | 'VOIDED';

function derivePaymentStatus(bill: AxiomBillDetailResponse): PaymentStatus {
  const total = toNumber(bill.total_amount);
  const balance = toNumber(bill.balance_amount);
  const zero = 0.005;
  if (total <= zero && balance <= zero) return 'VOIDED';
  if (balance <= zero) return 'PAID';
  const dueDate = bill.due_date ? new Date(bill.due_date) : null;
  const overdue =
    dueDate !== null &&
    !Number.isNaN(dueDate.getTime()) &&
    dueDate.getTime() < Date.now();
  if (balance < total - zero) return overdue ? 'OVERDUE' : 'PARTIAL';
  return overdue ? 'OVERDUE' : 'OPEN';
}

const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  PAID: 'Paid',
  PARTIAL: 'Partial',
  OPEN: 'Open',
  OVERDUE: 'Overdue',
  VOIDED: 'Voided',
};

function paymentStatusTone(status: PaymentStatus) {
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

function parsePoLineReference(value: string | null) {
  if (!value) return null;
  const scopedParts = value.split('|');
  const objectAndLine = scopedParts.at(-1) ?? value;
  const [poId, lineId] = objectAndLine.split(':');
  return {
    environment: scopedParts.length > 1 ? scopedParts[0] : null,
    poId: poId || objectAndLine,
    lineId: lineId || null,
    rawValue: value,
  };
}

function PoLineReference({ value }: { value: string | null }) {
  const reference = parsePoLineReference(value);
  if (!reference) {
    return <p className="text-sm font-medium text-muted-foreground">N/A</p>;
  }
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-xs font-medium text-foreground">
          <Briefcase className="size-3 text-muted-foreground/70" />
          PO {reference.poId}
        </span>
        {reference.lineId && (
          <span className="inline-flex items-center rounded-md border border-border bg-background px-2 py-0.5 text-xs font-medium text-foreground">
            Line {reference.lineId}
          </span>
        )}
      </div>
      {reference.environment && (
        <p className="text-[10px] uppercase tracking-widest text-muted-foreground/60">
          {reference.environment}
        </p>
      )}
    </div>
  );
}

function getSourceInvoiceLabel(bill: AxiomBillDetailResponse) {
  return bill.vendor_invoice_number || bill.doc_number || 'Source invoice';
}

function cleanPrivateNote(note: string | null, invoiceLabel: string) {
  if (!note) return null;
  const withoutInternalId = note
    .replace(/\s*\|?\s*invoice_id=[^\s|]+/gi, '')
    .trim();
  if (!withoutInternalId) return invoiceLabel;
  return withoutInternalId;
}

function PrivateNoteContent({ bill }: { bill: AxiomBillDetailResponse }) {
  const invoiceLabel = getSourceInvoiceLabel(bill);
  const cleanedNote = cleanPrivateNote(bill.private_note, invoiceLabel);
  const invoiceHref = bill.invoice_id
    ? `/axiom/invoice-review/${encodeURIComponent(bill.invoice_id)}`
    : null;

  if (!cleanedNote && !invoiceHref) return null;
  if (!invoiceHref) {
    return <p className="text-sm text-muted-foreground">{cleanedNote}</p>;
  }

  const invoiceIndex = cleanedNote?.indexOf(invoiceLabel) ?? -1;
  if (cleanedNote && invoiceIndex >= 0) {
    const before = cleanedNote.slice(0, invoiceIndex);
    const after = cleanedNote.slice(invoiceIndex + invoiceLabel.length);
    return (
      <p className="text-sm text-muted-foreground">
        {before}
        <Link
          className="font-medium text-primary hover:underline"
          href={invoiceHref}
        >
          {invoiceLabel}
        </Link>
        {after}
      </p>
    );
  }

  return (
    <p className="text-sm text-muted-foreground">
      {cleanedNote ? `${cleanedNote} · ` : null}
      <Link
        className="font-medium text-primary hover:underline"
        href={invoiceHref}
      >
        {invoiceLabel}
      </Link>
    </p>
  );
}

function decodeRouteParam(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

async function loadBillDetail(billId: string): Promise<{
  bill: AxiomBillDetailResponse | null;
  error: string | null;
}> {
  const decodedBillId = decodeRouteParam(billId);
  const nextPath = `/axiom/bills/${encodeURIComponent(decodedBillId)}`;
  const token = await requireAuthToken(nextPath);

  const response = await fetchBackendFromServer(
    `/api/v1/axiom/bills/${encodeURIComponent(decodedBillId)}`,
    { method: 'GET' },
    token,
  );
  redirectIfUnauthorizedResponse(response, nextPath);
  const rawBody = (await response.text()).trim();
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!response.ok) {
    if (contentType.includes('application/json') && rawBody.length > 0) {
      try {
        const payload = JSON.parse(rawBody) as { detail?: string };
        return {
          bill: null,
          error: payload.detail?.trim() || 'Bill detail is not available.',
        };
      } catch {
        return { bill: null, error: rawBody || 'Bill detail is not available.' };
      }
    }
    return { bill: null, error: rawBody || 'Bill detail is not available.' };
  }

  try {
    return {
      bill: JSON.parse(rawBody) as AxiomBillDetailResponse,
      error: null,
    };
  } catch {
    return { bill: null, error: 'Failed to parse bill detail.' };
  }
}

function HeaderActions({ bill }: { bill?: AxiomBillDetailResponse | null }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button asChild variant="ghost" size="sm" className="gap-1.5">
        <Link href="/axiom/bills">
          <ArrowLeft className="size-3.5" />
          Bills
        </Link>
      </Button>
      <Button asChild variant="ghost" size="sm" className="gap-1.5">
        <Link href="/axiom/invoice-review">Invoice review</Link>
      </Button>
      {bill?.invoice_id ? (
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link href={`/axiom/invoice-review/${encodeURIComponent(bill.invoice_id)}`}>
            <ExternalLink className="size-3.5" />
            Source invoice
          </Link>
        </Button>
      ) : null}
    </div>
  );
}

export default async function AxiomBillDetailPage({
  params,
}: AxiomBillDetailPageProps) {
  const { billId } = await params;
  const { bill, error } = await loadBillDetail(billId);

  if (!bill) {
    return (
      <div className="space-y-4">
        <HeaderActions />
        <Card className="border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
          {error || 'Bill detail is not available.'}
        </Card>
      </div>
    );
  }

  const currency = bill.currency_code ?? 'USD';
  const total = toNumber(bill.total_amount);
  const balance = toNumber(bill.balance_amount);
  const paid = Math.max(0, total - balance);
  const paidRatio = total > 0 ? Math.min(1, paid / total) : 0;
  const paymentStatus = derivePaymentStatus(bill);
  const environmentLabel = formatEnvironmentLabel(bill.qb_environment);
  const lineTotal = bill.lines.reduce(
    (sum, line) => sum + toNumber(line.line_amount),
    0,
  );
  const taxAmount = toNumber(bill.qb_total_tax);
  const hasTaxBreakdown = taxAmount > 0.005;

  return (
    <div className="space-y-6">
      <HeaderActions bill={bill} />

      {/* Hero card */}
      <Card className="overflow-hidden p-0">
        <div className="border-b border-border/60 bg-gradient-to-br from-muted/40 to-transparent p-6">
          <div className="flex flex-wrap items-start gap-4">
            <div
              className={`flex size-14 shrink-0 items-center justify-center rounded-2xl text-base font-semibold ${vendorPalette(bill.vendor_name)}`}
              aria-hidden
            >
              {getInitials(bill.vendor_name)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-muted-foreground">
                QuickBooks Bill
              </p>
              <h1 className="mt-1 text-2xl font-semibold text-foreground sm:text-3xl">
                {bill.vendor_invoice_number ||
                  bill.doc_number ||
                  bill.qb_bill_id}
              </h1>
              <p className="mt-1 text-sm font-medium text-muted-foreground">
                {bill.vendor_name ?? 'Unknown vendor'}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <StatusBadge
                  status={mapVendorInvoiceStatusTone(bill.status)}
                  label={formatVendorInvoiceStatus(bill.status)}
                  size="sm"
                />
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${paymentStatusTone(paymentStatus)}`}
                >
                  {PAYMENT_STATUS_LABEL[paymentStatus]}
                </span>
                {environmentLabel && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    <Building2 className="size-3" />
                    {environmentLabel}
                  </span>
                )}
              </div>
            </div>

            {/* Amount panel */}
            <div className="flex w-full flex-col items-start gap-1 sm:w-auto sm:items-end">
              <p className="text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
                Total
              </p>
              <p className="text-3xl font-semibold text-foreground">
                {formatAmount(bill.total_amount, currency)}
              </p>
              {hasTaxBreakdown && (
                <dl className="mt-3 w-full space-y-1 border-t border-border/60 pt-3 text-xs sm:w-48">
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-muted-foreground">Line subtotal</dt>
                    <dd className="font-medium text-foreground">
                      {formatAmount(lineTotal, currency)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-muted-foreground">Tax</dt>
                    <dd className="font-medium text-foreground">
                      {formatAmount(taxAmount, currency)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-border/50 pt-1">
                    <dt className="font-medium text-foreground">Total</dt>
                    <dd className="font-semibold text-foreground">
                      {formatAmount(bill.total_amount, currency)}
                    </dd>
                  </div>
                </dl>
              )}
              {total > 0 && (
                <div className="mt-2 w-full sm:w-48">
                  <div
                    className="h-1.5 overflow-hidden rounded-full bg-muted"
                    aria-hidden
                  >
                    <div
                      className={`h-full transition-all ${
                        paymentStatus === 'PAID'
                          ? 'bg-emerald-500'
                          : paymentStatus === 'OVERDUE'
                            ? 'bg-red-500'
                            : 'bg-amber-400'
                      }`}
                      style={{ width: `${paidRatio * 100}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>
                      Paid {formatAmount(paid, currency)}
                    </span>
                    <span
                      className={
                        balance > 0.005
                          ? 'font-semibold text-amber-600 dark:text-amber-400'
                          : 'font-semibold text-emerald-600 dark:text-emerald-400'
                      }
                    >
                      {balance > 0.005
                        ? `Open ${formatAmount(balance, currency)}`
                        : 'Paid in full'}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Summary grid */}
        <dl className="grid grid-cols-1 gap-px bg-border/40 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryItem
            icon={<Calendar className="size-3.5" />}
            label="Bill date"
            value={formatDate(bill.txn_date)}
          />
          <SummaryItem
            icon={<CalendarClock className="size-3.5" />}
            label="Due date"
            value={formatDate(bill.due_date)}
            valueClassName={
              paymentStatus === 'OVERDUE'
                ? 'text-red-600 dark:text-red-400'
                : undefined
            }
          />
          <SummaryItem
            icon={<Layers className="size-3.5" />}
            label="Lines"
            value={`${bill.line_count} line${bill.line_count !== 1 ? 's' : ''}`}
          />
          <SummaryItem
            icon={<CircleDollarSign className="size-3.5" />}
            label="Currency"
            value={currency}
          />
          <SummaryItem
            icon={<Hash className="size-3.5" />}
            label="Doc number"
            value={bill.doc_number ?? '—'}
          />
          <SummaryItem
            icon={<ReceiptText className="size-3.5" />}
            label="Vendor invoice"
            value={bill.vendor_invoice_number ?? '—'}
          />
          <SummaryItem
            icon={<FileText className="size-3.5" />}
            label="QB bill ID"
            value={bill.qb_bill_id}
            valueClassName="truncate text-xs font-mono"
          />
          <SummaryItem
            icon={<CalendarClock className="size-3.5" />}
            label="Updated"
            value={formatDate(bill.qb_last_updated_at ?? bill.qb_created_at)}
          />
        </dl>

        {/* Notes */}
        {(bill.private_note || bill.invoice_id || bill.memo) && (
          <div className="grid gap-px border-t border-border/40 bg-border/40 sm:grid-cols-2">
            {(bill.private_note || bill.invoice_id) && (
              <div className="bg-background p-4">
                <p className="inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
                  <StickyNote className="size-3" />
                  Private note
                </p>
                <div className="mt-1.5">
                  <PrivateNoteContent bill={bill} />
                </div>
              </div>
            )}
            {bill.memo && (
              <div className="bg-background p-4">
                <p className="inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
                  <FileText className="size-3" />
                  Memo
                </p>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  {bill.memo}
                </p>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Line detail */}
      <Card className="overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Layers className="size-4" />
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-muted-foreground">
                Bill lines
              </p>
              <h2 className="text-base font-semibold text-foreground">
                {bill.lines.length} line item
                {bill.lines.length !== 1 ? 's' : ''}
              </h2>
            </div>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/70">
              Line total
            </p>
            <p className="text-base font-semibold text-foreground">
              {formatAmount(lineTotal, currency)}
            </p>
          </div>
        </div>

        {bill.lines.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <Layers className="mb-3 size-8 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">
              No line items on this bill.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/40">
            {bill.lines.map((line, index) => (
              <BillLineRow
                key={line.qb_bill_line_id}
                line={line}
                index={index}
                currency={currency}
              />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function SummaryItem({
  icon,
  label,
  value,
  valueClassName,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="flex flex-col gap-0.5 bg-background px-5 py-3">
      <dt className="inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
        {icon}
        {label}
      </dt>
      <dd
        className={`text-sm font-medium text-foreground ${valueClassName ?? ''}`}
      >
        {value}
      </dd>
    </div>
  );
}

function BillLineRow({
  line,
  index,
  currency,
}: {
  line: AxiomBillDetailLineItem;
  index: number;
  currency: string;
}) {
  const workerName = line.candidate_name ?? 'Unknown worker';
  const hasWeek = line.week_start || line.week_end;

  return (
    <div className="px-6 py-4 transition-colors hover:bg-muted/20">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-semibold text-muted-foreground">
          {index + 1}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <User className="size-3.5 text-muted-foreground/70" />
              {workerName}
            </p>
            <StatusBadge status="approved" label="Billed" size="sm" />
          </div>
          {hasWeek && (
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Calendar className="size-3" />
              {formatDate(line.week_start)} – {formatDate(line.week_end)}
            </p>
          )}
        </div>
        <div className="text-right">
          <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
            Amount
          </p>
          <p className="text-base font-semibold text-foreground">
            {formatAmount(line.line_amount, currency)}
          </p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <LineMetric
          label="Hours"
          value={line.hours_billed === null ? 'N/A' : String(line.hours_billed)}
        />
        <LineMetric
          label="Rate"
          value={formatAmount(line.pay_rate, currency)}
        />
        <LineMetric
          label="Amount"
          value={formatAmount(line.line_amount, currency)}
        />
        <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2">
          <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
            PO line
          </p>
          <div className="mt-1">
            <PoLineReference value={line.qb_po_line_id} />
          </div>
        </div>
      </div>

      {line.description && (
        <p className="mt-3 rounded-lg border border-border/40 bg-muted/10 px-3 py-2 text-xs text-muted-foreground">
          {line.description}
        </p>
      )}
    </div>
  );
}

function LineMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2">
      <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
        {label}
      </p>
      <p className="mt-1 text-sm font-semibold text-foreground">{value}</p>
    </div>
  );
}
