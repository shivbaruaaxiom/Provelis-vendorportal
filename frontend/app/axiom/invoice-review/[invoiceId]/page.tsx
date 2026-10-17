import Link from 'next/link';
import { AlertTriangle, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { fetchBackendFromServer } from '@/lib/server-backend';
import {
  redirectIfUnauthorizedResponse,
  requireAuthToken,
} from '@/lib/server-session';
import { formatVendorInvoiceStatus } from '@/lib/vendor-invoice-status';
import {
  InvoiceAttachmentList,
  type InvoiceFileItem,
} from '@/components/invoices/invoice-attachment-list';
import { InvoiceLifecycleTimeline } from '@/components/invoices/invoice-lifecycle-timeline';
import {
  AxiomInvoiceLineApproveButton,
  AxiomInvoiceReviewActions,
} from '@/components/axiom/axiom-invoice-review-actions';

interface AxiomInvoiceDetailLineItem {
  invoice_line_id: string;
  candidate_name: string | null;
  week_start: string | null;
  week_end: string | null;
  hours_billed: string | number;
  pay_rate: string | number;
  line_amount: string | number;
  qb_po_line_id: string | null;
  match_status: string;
  match_reason_code: string | null;
}

interface AxiomInvoiceDetailResponse {
  invoice_id: string;
  vendor_invoice_number: string;
  vendor_name: string | null;
  period_label: string | null;
  invoice_date: string | null;
  submitted_at: string | null;
  validated_at: string | null;
  approved_at: string | null;
  amount: string | number | null;
  status: string;
  qb_bill_id: string | null;
  note: string | null;
  line_count: number;
  exception_count: number;
  worker_names: string | null;
  total_hours: string | number | null;
  file_count: number;
  week_range: string | null;
  linked_ticket_id: string | null;
  linked_ticket_number: string | null;
  linked_ticket_status: string | null;
  lifecycle_events: Array<{
    event_type: string;
    title: string;
    detail: string | null;
    event_at: string;
    is_internal_only: boolean;
  }>;
  lines: AxiomInvoiceDetailLineItem[];
}

interface AxiomInvoiceDetailPageProps {
  params: Promise<{ invoiceId: string }>;
}

function toNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const n = typeof value === 'string' ? Number(value) : value;
  return Number.isNaN(n) ? 0 : n;
}

function formatAmount(value: string | number | null | undefined) {
  if (value === null || value === undefined) return 'N/A';
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (Number.isNaN(numeric)) return String(value);
  return `$${numeric.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(value: string | null | undefined) {
  if (!value) return 'N/A';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString();
}

function formatStatus(status: string) {
  return status
    .split('_')
    .map((part) => `${part.charAt(0)}${part.slice(1).toLowerCase()}`)
    .join(' ');
}

function mapStatusTone(status: string) {
  switch (status) {
    case 'PAID':
    case 'CLOSED':
      return 'paid';
    case 'VALIDATED':
      return 'pending';
    case 'REJECTED':
    case 'CORRECTION_NEEDED':
    case 'EXCEPTION':
      return 'needs-action';
    case 'PAYABLE':
    case 'SCHEDULED':
    case 'SENT_TO_QB':
    case 'QB_CREATED':
    case 'APPROVED_AWAITING_CLIENT_PAYMENT':
    case 'PARTIALLY_PAYABLE':
      return 'approved';
    default:
      return 'in-review';
  }
}

/** Square status chip — sharp edges, tone-driven. */
function statusChipTone(tone: string) {
  switch (tone) {
    case 'paid':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400';
    case 'approved':
      return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-400';
    case 'needs-action':
      return 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400';
    case 'pending':
      return 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-400';
    case 'in-review':
    default:
      return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400';
  }
}

function parsePoLineReference(value: string | null) {
  if (!value) return null;
  const scopedParts = value.split('|');
  const objectAndLine = scopedParts.at(-1) ?? value;
  const [poId, lineId] = objectAndLine.split(':');
  return {
    poId: poId || objectAndLine,
    lineId: lineId || null,
  };
}

async function loadInvoiceAttachments(
  invoiceId: string,
  token: string,
): Promise<InvoiceFileItem[]> {
  try {
    const response = await fetchBackendFromServer(
      `/api/v1/axiom/vendor-invoices/${encodeURIComponent(invoiceId)}/attachments`,
      { method: 'GET' },
      token,
    );
    redirectIfUnauthorizedResponse(
      response,
      `/axiom/invoice-review/${encodeURIComponent(invoiceId)}`,
    );
    if (!response.ok) return [];
    const data = (await response.json()) as { files: InvoiceFileItem[] };
    return data.files ?? [];
  } catch {
    return [];
  }
}

async function loadInvoiceDetail(invoiceId: string): Promise<{
  invoice: AxiomInvoiceDetailResponse | null;
  error: string | null;
}> {
  const nextPath = `/axiom/invoice-review/${encodeURIComponent(invoiceId)}`;
  const token = await requireAuthToken(nextPath);

  const response = await fetchBackendFromServer(
    `/api/v1/axiom/vendor-invoices/${encodeURIComponent(invoiceId)}`,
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
          invoice: null,
          error: payload.detail?.trim() || 'Invoice detail is not available.',
        };
      } catch {
        return {
          invoice: null,
          error: rawBody || 'Invoice detail is not available.',
        };
      }
    }
    return {
      invoice: null,
      error: rawBody || 'Invoice detail is not available.',
    };
  }

  try {
    return {
      invoice: JSON.parse(rawBody) as AxiomInvoiceDetailResponse,
      error: null,
    };
  } catch {
    return { invoice: null, error: 'Failed to parse invoice detail.' };
  }
}

export default async function AxiomInvoiceDetailPage({
  params,
}: AxiomInvoiceDetailPageProps) {
  const { invoiceId } = await params;
  const { invoice, error } = await loadInvoiceDetail(invoiceId);
  const token = invoice
    ? await requireAuthToken(`/axiom/invoice-review/${encodeURIComponent(invoiceId)}`)
    : null;
  const attachments =
    invoice && token ? await loadInvoiceAttachments(invoiceId, token) : [];
  const isReviewableInvoice =
    invoice !== null &&
    ['SUBMITTED', 'UNDER_VALIDATION', 'VALIDATED', 'EXCEPTION'].includes(
      invoice.status,
    );
  const backHref = isReviewableInvoice
    ? '/axiom/invoice-review'
    : '/axiom/invoice-history';
  const backLabel = isReviewableInvoice ? 'Invoice review' : 'Invoice history';

  if (!invoice) {
    return (
      <div className="space-y-3">
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link href="/axiom/invoice-review">
            <ArrowLeft className="size-3.5" />
            Invoice review
          </Link>
        </Button>
        <p className="border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error || 'Invoice detail is not available.'}
        </p>
      </div>
    );
  }

  const unresolvedLines = invoice.lines.filter(
    (line) => !['MATCHED', 'EXCEPTION_APPROVED'].includes(line.match_status),
  );
  const hasUnresolvedExceptions = unresolvedLines.length > 0;
  const lineTotal = invoice.lines.reduce(
    (sum, line) => sum + toNumber(line.line_amount),
    0,
  );

  const kpis: { label: string; value: string; tone?: string; mono?: boolean }[] = [
    { label: 'Total billed', value: formatAmount(invoice.amount), mono: true },
    {
      label: 'Hours',
      value:
        invoice.total_hours !== null && invoice.total_hours !== undefined
          ? String(invoice.total_hours)
          : '—',
      mono: true,
    },
    { label: 'Lines', value: String(invoice.line_count), mono: true },
    {
      label: 'Exceptions',
      value: String(invoice.exception_count),
      mono: true,
      tone:
        invoice.exception_count > 0
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-emerald-600 dark:text-emerald-400',
    },
    { label: 'Weeks', value: invoice.week_range ?? '—' },
    { label: 'Workers', value: invoice.worker_names ?? '—' },
  ];

  const details: { label: string; value: string; mono?: boolean }[] = [
    { label: 'Invoice #', value: invoice.vendor_invoice_number, mono: true },
    { label: 'Period', value: invoice.period_label ?? '—' },
    { label: 'Vendor', value: invoice.vendor_name ?? 'N/A' },
    { label: 'Submitted', value: formatDate(invoice.submitted_at ?? invoice.invoice_date), mono: true },
    { label: 'Validated', value: formatDate(invoice.validated_at), mono: true },
    { label: 'Approved', value: formatDate(invoice.approved_at), mono: true },
    { label: 'QuickBooks bill', value: invoice.qb_bill_id ?? 'Pending', mono: true },
  ];
  if (invoice.linked_ticket_number) {
    details.push({ label: 'Linked ticket', value: invoice.linked_ticket_number, mono: true });
  }

  return (
    <div className="space-y-3 -mt-4 md:-mt-6">
      {/* Single slim header row — ← back | vendor | status + exceptions | review actions */}
      <div className="sticky top-0 z-20 -mx-4 pb-2 pt-5 md:pt-8 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-6 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="-ml-2 gap-1.5">
            <Link href={backHref}>
              <ArrowLeft className="size-3.5" />
              {backLabel}
            </Link>
          </Button>
          <div className="hidden h-5 w-px bg-border sm:block" />
          <span className="truncate font-semibold text-foreground" title={invoice.vendor_name ?? undefined}>
            {invoice.vendor_name ?? 'Unknown vendor'}
          </span>
          <span className="hidden shrink-0 font-mono text-xs text-muted-foreground sm:inline">
            {invoice.vendor_invoice_number}
          </span>
          <span
            className={cn(
              'inline-flex shrink-0 items-center border px-2 py-0.5 text-[10px] font-medium',
              statusChipTone(mapStatusTone(invoice.status)),
            )}
          >
            {formatVendorInvoiceStatus(invoice.status)}
          </span>
          {invoice.exception_count > 0 ? (
            <span className="inline-flex shrink-0 items-center gap-1 border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400">
              <AlertTriangle className="size-3" />
              {invoice.exception_count} exception{invoice.exception_count !== 1 ? 's' : ''}
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400">
              <CheckCircle2 className="size-3" />
              No exceptions
            </span>
          )}
        </div>
        {isReviewableInvoice && (
          <AxiomInvoiceReviewActions
            compact
            invoiceId={invoice.invoice_id}
            invoiceStatus={invoice.status}
            hasUnresolvedExceptions={hasUnresolvedExceptions}
            linkedTicketId={invoice.linked_ticket_id}
            qbBillId={invoice.qb_bill_id}
          />
        )}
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
              title={kpi.value}
            >
              {kpi.value}
            </span>
          </div>
        ))}
      </div>

      {/* Review note — one-line square banner */}
      {invoice.note && (
        <div className="flex items-start gap-2 border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm dark:border-amber-900/50 dark:bg-amber-950/20">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p className="text-amber-900 dark:text-amber-300">
            <span className="font-medium">Review note.</span>{' '}
            <span className="text-amber-800/80 dark:text-amber-300/80">{invoice.note}</span>
          </p>
        </div>
      )}

      {/* Two-column body */}
      <div className="grid items-start gap-3 lg:grid-cols-3">
        {/* Line items — dense table */}
        <div className="lg:col-span-2">
          <Card className="overflow-hidden p-0">
            <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
              <div className="flex items-baseline gap-2">
                <p className="ax-label text-foreground">Line items</p>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {invoice.lines.length}
                </span>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Line total{' '}
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {formatAmount(lineTotal)}
                </span>
              </span>
            </div>

            {invoice.lines.length === 0 ? (
              <p className="px-3 py-3 text-sm text-muted-foreground">
                No line items on this invoice.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40">
                    <tr className="text-left">
                      <th className="ax-label px-3 py-2 w-8 text-right">#</th>
                      <th className="ax-label px-3 py-2">Worker</th>
                      <th className="ax-label px-3 py-2">Week</th>
                      <th className="ax-label px-3 py-2">Match</th>
                      <th className="ax-label px-3 py-2 text-right">Hours</th>
                      <th className="ax-label px-3 py-2 text-right">Rate</th>
                      <th className="ax-label px-3 py-2 text-right">Amount</th>
                      <th className="ax-label px-3 py-2">PO line</th>
                      {isReviewableInvoice && (
                        <th className="ax-label px-3 py-2 text-right" aria-label="Action" />
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {invoice.lines.map((line, index) => {
                      const needsAction = !['MATCHED', 'EXCEPTION_APPROVED'].includes(
                        line.match_status,
                      );
                      const ref = parsePoLineReference(line.qb_po_line_id);
                      return (
                        <tr
                          key={line.invoice_line_id}
                          className={cn(
                            'transition-colors',
                            needsAction
                              ? 'bg-amber-50/40 hover:bg-amber-50/60 dark:bg-amber-950/10'
                              : 'hover:bg-muted/40',
                          )}
                        >
                          <td className="px-3 py-2 text-right tabular-nums text-muted-foreground/70">
                            {index + 1}
                          </td>
                          <td className="max-w-[12rem] px-3 py-2">
                            <p className="truncate font-medium text-foreground">
                              {line.candidate_name ?? 'Unknown worker'}
                            </p>
                            {line.match_reason_code && (
                              <p className="truncate text-[11px] text-amber-600 dark:text-amber-400">
                                {formatStatus(line.match_reason_code)}
                              </p>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                            {line.week_start || line.week_end
                              ? `${formatDate(line.week_start)} – ${formatDate(line.week_end)}`
                              : '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <span
                              className={cn(
                                'inline-flex items-center border px-2 py-0.5 text-[10px] font-medium',
                                statusChipTone(needsAction ? 'needs-action' : 'paid'),
                              )}
                            >
                              {formatStatus(line.match_status)}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-foreground">
                            {String(line.hours_billed)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                            {formatAmount(line.pay_rate)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-foreground">
                            {formatAmount(line.line_amount)}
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
                              <span className="text-[11px] italic text-muted-foreground/70">
                                Not matched
                              </span>
                            )}
                          </td>
                          {isReviewableInvoice && (
                            <td className="whitespace-nowrap px-3 py-2 text-right">
                              {needsAction ? (
                                <AxiomInvoiceLineApproveButton
                                  invoiceId={invoice.invoice_id}
                                  invoiceLineId={line.invoice_line_id}
                                  disabled={[
                                    'QB_CREATED',
                                    'PAID',
                                    'PARTIALLY_PAID',
                                    'CLOSED',
                                  ].includes(invoice.status)}
                                />
                              ) : null}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                    <tr className="border-t-2 border-border bg-muted/30 font-medium">
                      <td className="px-3 py-2" />
                      <td className="px-3 py-2 text-foreground" colSpan={5}>
                        Total
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">
                        {formatAmount(lineTotal)}
                      </td>
                      <td className="px-3 py-2" />
                      {isReviewableInvoice && <td className="px-3 py-2" />}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="overflow-hidden p-0">
            <div className="border-b border-border bg-muted/40 px-3 py-2">
              <p className="ax-label text-foreground">Timeline</p>
            </div>
            <div className="p-3">
              <InvoiceLifecycleTimeline
                events={invoice.lifecycle_events}
                audience="axiom"
              />
            </div>
          </Card>
        </div>

        {/* Sidebar */}
        <aside className="space-y-3">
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

          {attachments.length > 0 && (
            <Card className="overflow-hidden p-0">
              <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
                <p className="ax-label text-foreground">Attachments</p>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {attachments.length}
                </span>
              </div>
              <div className="p-3">
                <InvoiceAttachmentList
                  invoiceId={invoiceId}
                  files={attachments}
                  basePath="/api/axiom/vendor-invoices"
                  showHeading={false}
                />
              </div>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
