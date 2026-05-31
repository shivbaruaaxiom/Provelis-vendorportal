import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  ExternalLink,
  Hash,
  Layers,
  Paperclip,
  Receipt,
  TicketCheck,
  User,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/common/StatusBadge';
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

function PoLineChip({ value }: { value: string | null }) {
  const ref = parsePoLineReference(value);
  if (!ref) {
    return (
      <span className="text-xs italic text-muted-foreground/70">Not matched</span>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      <span className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground">
        <Briefcase className="size-3 text-muted-foreground/70" />
        PO {ref.poId}
      </span>
      {ref.lineId && (
        <span className="inline-flex items-center rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground">
          Line {ref.lineId}
        </span>
      )}
    </div>
  );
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
  const backLabel = isReviewableInvoice
    ? 'Invoice review'
    : 'Invoice history';

  if (!invoice) {
    return (
      <div className="space-y-4">
        <Button asChild variant="ghost" size="sm" className="gap-1.5">
          <Link href="/axiom/invoice-review">
            <ArrowLeft className="size-3.5" />
            Invoice review
          </Link>
        </Button>
        <Card className="border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
          {error || 'Invoice detail is not available.'}
        </Card>
      </div>
    );
  }

  const unresolvedLines = invoice.lines.filter(
    (line) => !['MATCHED', 'EXCEPTION_APPROVED'].includes(line.match_status),
  );
  const hasUnresolvedExceptions = unresolvedLines.length > 0;

  return (
    <div className="space-y-6">
      {/* Sticky action bar */}
      <div className="sticky top-0 z-20 -mx-4 border-b border-border bg-background/95 px-4 py-2.5 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Button asChild variant="ghost" size="sm" className="gap-1.5">
              <Link href={backHref}>
                <ArrowLeft className="size-3.5" />
                {backLabel}
              </Link>
            </Button>
            <div className="hidden h-5 w-px bg-border sm:block" />
            <div className="hidden min-w-0 items-center gap-2 sm:flex">
              <Receipt className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate text-sm font-semibold text-foreground">
                {invoice.vendor_invoice_number}
              </span>
              <StatusBadge
                status={mapStatusTone(invoice.status)}
                label={formatVendorInvoiceStatus(invoice.status)}
                size="sm"
              />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/70">
                Total
              </p>
              <p className="text-base font-semibold leading-tight text-foreground">
                {formatAmount(invoice.amount)}
              </p>
            </div>
            {invoice.qb_bill_id ? (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="gap-1.5"
              >
                <Link href={`/axiom/bills/${encodeURIComponent(invoice.qb_bill_id)}`}>
                  <ExternalLink className="size-3.5" />
                  QB bill
                </Link>
              </Button>
            ) : null}
            {invoice.linked_ticket_id ? (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="gap-1.5"
              >
                <Link
                  href={`/axiom/tickets/${encodeURIComponent(invoice.linked_ticket_id)}`}
                >
                  <TicketCheck className="size-3.5" />
                  {invoice.linked_ticket_number ?? 'Linked ticket'}
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Hero card */}
      <Card className="overflow-hidden p-0">
        <div className="border-b border-border/60 bg-gradient-to-br from-muted/40 to-transparent p-6">
          <div className="flex flex-wrap items-start gap-4">
            <div
              className={`flex size-14 shrink-0 items-center justify-center rounded-2xl text-base font-semibold ${vendorPalette(invoice.vendor_name)}`}
              aria-hidden
            >
              {getInitials(invoice.vendor_name)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-muted-foreground">
                Invoice
              </p>
              <h1 className="mt-1 text-2xl font-semibold text-foreground sm:text-3xl">
                {invoice.vendor_invoice_number}
              </h1>
              <p className="mt-1 text-sm font-medium text-muted-foreground">
                {invoice.vendor_name ?? 'Unknown vendor'}
                {invoice.period_label && ` · ${invoice.period_label}`}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <StatusBadge
                  status={mapStatusTone(invoice.status)}
                  label={formatVendorInvoiceStatus(invoice.status)}
                  size="sm"
                />
                {invoice.exception_count > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-400">
                    <AlertTriangle className="size-3" />
                    {invoice.exception_count} exception
                    {invoice.exception_count !== 1 ? 's' : ''}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-400">
                    <CheckCircle2 className="size-3" />
                    No exceptions
                  </span>
                )}
                {invoice.qb_bill_id && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    <Building2 className="size-3" />
                    QB bill {invoice.qb_bill_id}
                  </span>
                )}
              </div>
            </div>

            <div className="flex w-full flex-col items-start gap-0.5 sm:w-auto sm:items-end">
              <p className="text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
                Total
              </p>
              <p className="text-3xl font-semibold text-foreground">
                {formatAmount(invoice.amount)}
              </p>
              {invoice.total_hours !== null &&
                invoice.total_hours !== undefined && (
                  <p className="text-[11px] text-muted-foreground">
                    {invoice.total_hours} hours billed
                  </p>
                )}
            </div>
          </div>
        </div>

        {/* Summary grid */}
        <dl className="grid grid-cols-2 gap-px bg-border/40 sm:grid-cols-3 lg:grid-cols-5">
          <SummaryItem
            icon={<Layers className="size-3" />}
            label="Lines"
            value={`${invoice.line_count} line${invoice.line_count !== 1 ? 's' : ''}`}
          />
          <SummaryItem
            icon={<Clock className="size-3" />}
            label="Total hours"
            value={
              invoice.total_hours !== null && invoice.total_hours !== undefined
                ? `${invoice.total_hours} hrs`
                : 'N/A'
            }
          />
          <SummaryItem
            icon={<CalendarDays className="size-3" />}
            label="Week range"
            value={invoice.week_range ?? 'N/A'}
          />
          <SummaryItem
            icon={<Paperclip className="size-3" />}
            label="Attachments"
            value={`${invoice.file_count} file${invoice.file_count !== 1 ? 's' : ''}`}
          />
          <SummaryItem
            icon={<Users className="size-3" />}
            label="Workers"
            value={invoice.worker_names ?? 'N/A'}
            valueClassName="truncate"
          />
        </dl>

        {invoice.note && (
          <div className="flex items-start gap-3 border-t border-border/40 bg-amber-50/60 p-4 dark:bg-amber-950/20">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-sm font-medium text-foreground">Review note</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {invoice.note}
              </p>
            </div>
          </div>
        )}

        {attachments.length > 0 && (
          <div className="border-t border-border/40 p-5">
            <p className="mb-3 inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.24em] text-muted-foreground">
              <Paperclip className="size-3" />
              Attachments ({attachments.length})
            </p>
            <InvoiceAttachmentList
              invoiceId={invoiceId}
              files={attachments}
              basePath="/api/axiom/vendor-invoices"
            />
          </div>
        )}
      </Card>

      {/* Two column body */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main column */}
        <div className="space-y-6 lg:col-span-2">
          {isReviewableInvoice && (
            <Card className="overflow-hidden p-0">
              <div className="border-b border-border/60 bg-primary/5 px-5 py-3">
                <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-primary">
                  Next step
                </p>
                <h2 className="mt-0.5 text-base font-semibold text-foreground">
                  Manual review actions
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Validate the invoice, approve any exception lines, then approve
                  the invoice or raise a vendor ticket.
                </p>
              </div>
              <div className="p-5">
                <AxiomInvoiceReviewActions
                  invoiceId={invoice.invoice_id}
                  invoiceStatus={invoice.status}
                  hasUnresolvedExceptions={hasUnresolvedExceptions}
                  linkedTicketId={invoice.linked_ticket_id}
                  qbBillId={invoice.qb_bill_id}
                />
              </div>
            </Card>
          )}

          {/* Lines */}
          <Card className="overflow-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-5 py-3">
              <div className="flex items-center gap-3">
                <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Layers className="size-4" />
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-muted-foreground">
                    Line breakdown
                  </p>
                  <h2 className="text-base font-semibold text-foreground">
                    {invoice.lines.length} line item
                    {invoice.lines.length !== 1 ? 's' : ''}
                  </h2>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                  invoice.exception_count > 0
                    ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-400'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-400'
                }`}
              >
                {invoice.exception_count > 0 ? (
                  <AlertTriangle className="size-3" />
                ) : (
                  <CheckCircle2 className="size-3" />
                )}
                {invoice.exception_count} exception
                {invoice.exception_count !== 1 ? 's' : ''}
              </span>
            </div>

            {invoice.lines.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <Layers className="mb-3 size-8 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">
                  No line items on this invoice.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border/40">
                {invoice.lines.map((line, index) => {
                  const needsAction = !['MATCHED', 'EXCEPTION_APPROVED'].includes(
                    line.match_status,
                  );
                  return (
                    <div
                      key={line.invoice_line_id}
                      className={`px-5 py-4 transition-colors ${
                        needsAction
                          ? 'bg-amber-50/30 hover:bg-amber-50/50 dark:bg-amber-950/10'
                          : 'hover:bg-muted/20'
                      }`}
                    >
                      <div className="flex flex-wrap items-start gap-3">
                        <div
                          className={`flex size-9 shrink-0 items-center justify-center rounded-lg text-xs font-semibold ${
                            needsAction
                              ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
                              : 'bg-muted text-muted-foreground'
                          }`}
                        >
                          {index + 1}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                              <User className="size-3.5 text-muted-foreground/70" />
                              {line.candidate_name ?? 'Unknown worker'}
                            </p>
                            <StatusBadge
                              status={needsAction ? 'needs-action' : 'approved'}
                              label={formatStatus(line.match_status)}
                              size="sm"
                            />
                          </div>
                          {(line.week_start || line.week_end) && (
                            <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                              <CalendarDays className="size-3" />
                              {formatDate(line.week_start)} –{' '}
                              {formatDate(line.week_end)}
                            </p>
                          )}
                        </div>
                        <div className="text-right">
                          <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
                            Amount
                          </p>
                          <p className="text-base font-semibold text-foreground">
                            {formatAmount(line.line_amount)}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <LineMetric
                          label="Hours"
                          value={String(line.hours_billed)}
                        />
                        <LineMetric
                          label="Rate"
                          value={formatAmount(line.pay_rate)}
                        />
                        <LineMetric
                          label="Amount"
                          value={formatAmount(line.line_amount)}
                        />
                        <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2">
                          <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
                            PO line
                          </p>
                          <div className="mt-1">
                            <PoLineChip value={line.qb_po_line_id} />
                          </div>
                        </div>
                      </div>

                      {line.match_reason_code && (
                        <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                          <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                          <span>{formatStatus(line.match_reason_code)}</span>
                        </div>
                      )}

                      {isReviewableInvoice && needsAction && (
                        <div className="mt-3 flex justify-end">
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
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        {/* Sidebar */}
        <aside className="space-y-6">
          <Card className="overflow-hidden p-0">
            <div className="border-b border-border/60 bg-muted/30 px-5 py-3">
              <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-muted-foreground">
                Details
              </p>
            </div>
            <dl className="divide-y divide-border/40">
              <DetailRow
                icon={<Building2 className="size-3" />}
                label="Vendor"
                value={invoice.vendor_name ?? 'N/A'}
              />
              <DetailRow
                icon={<CalendarDays className="size-3" />}
                label="Submitted"
                value={formatDate(invoice.submitted_at ?? invoice.invoice_date)}
              />
              <DetailRow
                icon={<CheckCircle2 className="size-3" />}
                label="Validated"
                value={formatDate(invoice.validated_at)}
              />
              <DetailRow
                icon={<CheckCircle2 className="size-3" />}
                label="Approved"
                value={formatDate(invoice.approved_at)}
              />
              <DetailRow
                icon={<Hash className="size-3" />}
                label="QuickBooks bill"
                value={invoice.qb_bill_id ?? 'Pending'}
                valueClassName="font-mono text-xs"
              />
              {invoice.linked_ticket_number && (
                <DetailRow
                  icon={<TicketCheck className="size-3" />}
                  label="Linked ticket"
                  value={invoice.linked_ticket_number}
                />
              )}
            </dl>
          </Card>

          <Card className="overflow-hidden p-0">
            <div className="border-b border-border/60 bg-muted/30 px-5 py-3">
              <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-muted-foreground">
                Invoice journey
              </p>
              <h2 className="mt-0.5 text-base font-semibold text-foreground">
                Timeline
              </h2>
            </div>
            <div className="p-5">
              <InvoiceLifecycleTimeline
                events={invoice.lifecycle_events}
                audience="axiom"
              />
            </div>
          </Card>
        </aside>
      </div>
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

function DetailRow({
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
    <div className="flex items-center justify-between gap-3 px-5 py-2.5">
      <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </dt>
      <dd
        className={`truncate text-right text-sm font-medium text-foreground ${valueClassName ?? ''}`}
      >
        {value}
      </dd>
    </div>
  );
}

