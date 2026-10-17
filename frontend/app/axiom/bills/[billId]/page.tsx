import Link from 'next/link';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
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
      return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400';
    case 'PARTIAL':
      return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-400';
    case 'OVERDUE':
      return 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400';
    case 'VOIDED':
      return 'border-border bg-muted text-muted-foreground';
    case 'OPEN':
    default:
      return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400';
  }
}

/** Square status chip — sharp edges, tone-driven. */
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

/** Hide raw machine-generated line descriptions (e.g. "WEEK: … | PO LINE: production|…"). */
function cleanLineDescription(description: string | null) {
  if (!description) return null;
  if (/PO LINE:|WEEK:/i.test(description)) return null;
  return description.trim() || null;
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
    return <p className="text-sm text-foreground">{cleanedNote}</p>;
  }

  const invoiceIndex = cleanedNote?.indexOf(invoiceLabel) ?? -1;
  if (cleanedNote && invoiceIndex >= 0) {
    const before = cleanedNote.slice(0, invoiceIndex);
    const after = cleanedNote.slice(invoiceIndex + invoiceLabel.length);
    return (
      <p className="text-sm text-foreground">
        {before}
        <Link className="font-medium text-primary hover:underline" href={invoiceHref}>
          {invoiceLabel}
        </Link>
        {after}
      </p>
    );
  }

  return (
    <p className="text-sm text-foreground">
      {cleanedNote ? `${cleanedNote} · ` : null}
      <Link className="font-medium text-primary hover:underline" href={invoiceHref}>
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

export default async function AxiomBillDetailPage({
  params,
}: AxiomBillDetailPageProps) {
  const { billId } = await params;
  const { bill, error } = await loadBillDetail(billId);

  if (!bill) {
    return (
      <div className="space-y-3">
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link href="/axiom/bills">
            <ArrowLeft className="size-3.5" />
            Bills
          </Link>
        </Button>
        <p className="border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error || 'Bill detail is not available.'}
        </p>
      </div>
    );
  }

  const currency = bill.currency_code ?? 'USD';
  const total = toNumber(bill.total_amount);
  const balance = toNumber(bill.balance_amount);
  const paid = Math.max(0, total - balance);
  const paymentStatus = derivePaymentStatus(bill);
  const environmentLabel = formatEnvironmentLabel(bill.qb_environment);
  const lineTotal = bill.lines.reduce(
    (sum, line) => sum + toNumber(line.line_amount),
    0,
  );
  const taxAmount = toNumber(bill.qb_total_tax);

  const kpis: { label: string; value: string; tone?: string; mono?: boolean }[] = [
    { label: 'Total', value: formatAmount(bill.total_amount, currency), mono: true },
    {
      label: balance > 0.005 ? 'Open balance' : 'Paid',
      value: balance > 0.005 ? formatAmount(balance, currency) : formatAmount(paid, currency),
      tone:
        balance > 0.005
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-emerald-600 dark:text-emerald-400',
      mono: true,
    },
    { label: 'Lines', value: String(bill.line_count), mono: true },
    { label: 'Bill date', value: formatDate(bill.txn_date), mono: true },
    {
      label: 'Due date',
      value: formatDate(bill.due_date),
      tone: paymentStatus === 'OVERDUE' ? 'text-red-600 dark:text-red-400' : undefined,
      mono: true,
    },
  ];

  const details: { label: string; value: string; mono?: boolean }[] = [
    { label: 'Vendor', value: bill.vendor_name ?? 'N/A' },
    { label: 'Line subtotal', value: formatAmount(lineTotal, currency), mono: true },
    { label: 'Tax', value: formatAmount(taxAmount, currency), mono: true },
    { label: 'Currency', value: currency },
    { label: 'Doc number', value: bill.doc_number ?? '—', mono: true },
    { label: 'Vendor invoice', value: bill.vendor_invoice_number ?? '—', mono: true },
    { label: 'QuickBooks bill ID', value: bill.qb_bill_id, mono: true },
    { label: 'Updated', value: formatDate(bill.qb_last_updated_at ?? bill.qb_created_at), mono: true },
  ];

  return (
    <div className="space-y-3 -mt-4 md:-mt-6">
      {/* Single slim header row — ← Bills | vendor | status chips | source invoice */}
      <div className="sticky top-0 z-20 -mx-4 pb-2 pt-5 md:pt-8 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-6 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="-ml-2 gap-1.5">
            <Link href="/axiom/bills">
              <ArrowLeft className="size-3.5" />
              Bills
            </Link>
          </Button>
          <div className="hidden h-5 w-px bg-border sm:block" />
          <span className="truncate font-semibold text-foreground" title={bill.vendor_name ?? undefined}>
            {bill.vendor_name ?? 'Unknown vendor'}
          </span>
          <span
            className={cn(
              'inline-flex shrink-0 items-center border px-2 py-0.5 text-[10px] font-medium',
              statusChipTone(bill.status),
            )}
          >
            {formatVendorInvoiceStatus(bill.status)}
          </span>
          <span
            className={cn(
              'inline-flex shrink-0 items-center border px-2 py-0.5 text-[10px] font-medium',
              paymentStatusTone(paymentStatus),
            )}
          >
            {PAYMENT_STATUS_LABEL[paymentStatus]}
          </span>
          {environmentLabel && (
            <span className="hidden shrink-0 items-center border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground sm:inline-flex">
              {environmentLabel}
            </span>
          )}
        </div>
        {bill.invoice_id ? (
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link href={`/axiom/invoice-review/${encodeURIComponent(bill.invoice_id)}`}>
              <ExternalLink className="size-3.5" />
              Source invoice
            </Link>
          </Button>
        ) : null}
      </div>

      {/* KPI strip — numbers never get their own panel */}
      <div className="flex flex-wrap items-stretch border border-border bg-card">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="flex min-w-0 items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0"
          >
            <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              {kpi.label}
            </span>
            <span
              className={cn(
                'truncate text-sm font-bold',
                kpi.mono && 'font-mono tabular-nums',
                kpi.tone ?? 'text-foreground',
              )}
            >
              {kpi.value}
            </span>
          </div>
        ))}
      </div>

      {/* Two-column layout */}
      <div className="grid items-start gap-3 lg:grid-cols-3">
        {/* Line items — dense table */}
        <div className="lg:col-span-2">
          <Card className="overflow-hidden p-0">
            <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
              <div className="flex items-baseline gap-2">
                <p className="ax-label text-foreground">Line items</p>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {bill.lines.length}
                </span>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Line total{' '}
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {formatAmount(lineTotal, currency)}
                </span>
              </span>
            </div>

            {bill.lines.length === 0 ? (
              <p className="px-3 py-3 text-sm text-muted-foreground">No line items on this bill.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40">
                    <tr className="text-left">
                      <th className="ax-label px-3 py-2 w-8 text-right">#</th>
                      <th className="ax-label px-3 py-2">Worker</th>
                      <th className="ax-label px-3 py-2">Week</th>
                      <th className="ax-label px-3 py-2 text-right">Hours</th>
                      <th className="ax-label px-3 py-2 text-right">Rate</th>
                      <th className="ax-label px-3 py-2 text-right">Amount</th>
                      <th className="ax-label px-3 py-2">PO line</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {bill.lines.map((line, index) => {
                      const ref = parsePoLineReference(line.qb_po_line_id);
                      const desc = cleanLineDescription(line.description);
                      return (
                        <tr key={line.qb_bill_line_id} className="hover:bg-muted/40">
                          <td className="px-3 py-2 text-right tabular-nums text-muted-foreground/70">
                            {index + 1}
                          </td>
                          <td className="max-w-[14rem] px-3 py-2">
                            <p className="truncate font-medium text-foreground">
                              {line.candidate_name ?? 'Unknown worker'}
                            </p>
                            {desc && (
                              <p className="truncate text-[11px] text-muted-foreground" title={desc}>
                                {desc}
                              </p>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                            {line.week_start || line.week_end
                              ? `${formatDate(line.week_start)} – ${formatDate(line.week_end)}`
                              : '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-foreground">
                            {line.hours_billed === null ? '—' : String(line.hours_billed)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                            {formatAmount(line.pay_rate, currency)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-foreground">
                            {formatAmount(line.line_amount, currency)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">
                            {ref ? (
                              <span className="inline-flex flex-wrap items-center gap-1">
                                <span className="inline-flex items-center border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                                  PO {ref.poId}
                                </span>
                                {ref.lineId && (
                                  <span className="inline-flex items-center border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                                    L{ref.lineId}
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/60">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="border-t-2 border-border bg-muted/30 font-medium">
                      <td className="px-3 py-2" />
                      <td className="px-3 py-2 text-foreground" colSpan={4}>
                        Total
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">
                        {formatAmount(lineTotal, currency)}
                      </td>
                      <td className="px-3 py-2" />
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        {/* Sidebar */}
        <aside className="space-y-3">
          {/* Details */}
          <Card className="overflow-hidden p-0">
            <div className="border-b border-border bg-muted/40 px-3 py-2">
              <p className="ax-label text-foreground">Details</p>
            </div>
            <dl className="divide-y divide-border text-sm">
              {details.map((row) => (
                <div
                  key={row.label}
                  className="flex items-baseline justify-between gap-3 px-3 py-2"
                >
                  <dt className="ax-label shrink-0 text-muted-foreground">{row.label}</dt>
                  <dd
                    className={cn(
                      'truncate text-right font-medium text-foreground',
                      row.mono && 'font-mono text-xs',
                    )}
                    title={row.value}
                  >
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>

          {/* Notes & memo */}
          {(bill.private_note || bill.invoice_id || bill.memo) && (
            <Card className="overflow-hidden p-0">
              <div className="border-b border-border bg-muted/40 px-3 py-2">
                <p className="ax-label text-foreground">Notes &amp; memo</p>
              </div>
              <div className="divide-y divide-border">
                {(bill.private_note || bill.invoice_id) && (
                  <div className="px-3 py-2">
                    <p className="ax-label text-muted-foreground">Private note</p>
                    <div className="mt-1">
                      <PrivateNoteContent bill={bill} />
                    </div>
                  </div>
                )}
                {bill.memo && (
                  <div className="px-3 py-2">
                    <p className="ax-label text-muted-foreground">Memo</p>
                    <p className="mt-1 text-sm text-foreground">{bill.memo}</p>
                  </div>
                )}
              </div>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
