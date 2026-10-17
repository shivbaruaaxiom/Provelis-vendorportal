'use client';

import Link from 'next/link';
import { AlertTriangle, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { InvoiceAttachmentList } from '@/components/invoices/invoice-attachment-list';
import { InvoiceLifecycleTimeline } from '@/components/invoices/invoice-lifecycle-timeline';
import { PaymentTimeline } from '@/components/invoices/payment-timeline';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useVendorInvoice } from '@/features/invoices/vendor/hooks/use-vendor-invoice';
import { useVendorInvoiceAttachments } from '@/features/invoices/vendor/hooks/use-vendor-invoice-attachments';
import {
  type VendorInvoiceDetailItem,
  type VendorInvoiceFileItem,
} from '@/features/invoices/vendor/types';
import {
  formatInvoiceAmount,
  formatInvoiceStatusDate,
  formatVendorInvoiceStatus,
  mapVendorInvoiceStatusTone,
} from '@/lib/vendor-invoice-status';
import { formatMoney, formatWorkspaceDate } from '@/lib/vendor-workspace-shared';
import { cn } from '@/lib/utils';

interface VendorInvoiceDetailPageClientProps {
  invoiceId: string;
  initialInvoice?: VendorInvoiceDetailItem | null;
  initialAttachments?: VendorInvoiceFileItem[];
  initialError?: string | null;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : null;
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

export function VendorInvoiceDetailPageClient({
  invoiceId,
  initialInvoice = null,
  initialAttachments = [],
  initialError = null,
}: VendorInvoiceDetailPageClientProps) {
  const {
    data: invoice = initialInvoice,
    error,
    isFetchedAfterMount,
    isPending,
    isFetching,
  } = useVendorInvoice(invoiceId, initialInvoice);
  const { data: attachments = initialAttachments } = useVendorInvoiceAttachments(
    invoiceId,
    initialAttachments.length > 0 ? initialAttachments : undefined
  );
  const errorMessage = getErrorMessage(error) ?? (isFetchedAfterMount ? null : initialError);
  const totalHours =
    invoice?.total_hours !== null && invoice?.total_hours !== undefined
      ? Number(invoice.total_hours)
      : null;

  if (isPending && !invoice) {
    return (
      <p className="border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
        Loading invoice detail…
      </p>
    );
  }

  if (!invoice) {
    return (
      <div className="space-y-3">
        <Button asChild variant="outline" size="sm">
          <Link href="/vendor/invoice-status">
            <ArrowLeft className="mr-1.5 size-4" />
            Back to invoice status
          </Link>
        </Button>
        <p className="border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {errorMessage || 'Invoice detail is not available.'}
        </p>
      </div>
    );
  }

  const needsAction = invoice.status === 'EXCEPTION' || invoice.status === 'CORRECTION_NEEDED';

  // KPI strip — metrics, never a panel-per-number.
  const kpis: { label: string; value: string; mono?: boolean }[] = [
    { label: 'Amount', value: formatInvoiceAmount(invoice.amount), mono: true },
  ];
  if (invoice.worker_names) kpis.push({ label: 'Worker(s)', value: invoice.worker_names });
  if (totalHours !== null && totalHours > 0) {
    kpis.push({
      label: 'Hours',
      value: Number.isInteger(totalHours) ? String(totalHours) : totalHours.toFixed(1),
      mono: true,
    });
  }
  if (invoice.line_count > 0) {
    kpis.push({ label: 'Lines', value: String(invoice.line_count), mono: true });
  }
  if (invoice.file_count > 0) {
    kpis.push({ label: 'Files', value: String(invoice.file_count), mono: true });
  }
  if (invoice.week_range) kpis.push({ label: 'Weeks', value: invoice.week_range });

  return (
    <div className="space-y-3 -mt-4 md:-mt-6">
      {/* Single slim header row — ← Back | invoice # | status | actions */}
      <div className="sticky top-0 z-20 -mx-4 pb-2 pt-5 md:pt-8 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-6 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link href="/vendor/invoice-status">
              <ArrowLeft className="mr-1.5 size-4" />
              Back
            </Link>
          </Button>
          <div className="hidden h-5 w-px bg-border sm:block" />
          <span className="truncate font-mono font-semibold text-foreground">
            {invoice.vendor_invoice_number}
          </span>
          <span
            className={cn(
              'inline-flex shrink-0 items-center border px-2 py-0.5 text-[10px] font-medium',
              statusChipTone(invoice.status),
            )}
          >
            {formatVendorInvoiceStatus(invoice.status)}
          </span>
          {isFetching ? (
            <span className="hidden text-[10px] uppercase tracking-[0.16em] text-muted-foreground sm:inline">
              Refreshing…
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {needsAction && (
            <Button asChild size="sm">
              <Link href={`/vendor/invoice-status/${encodeURIComponent(invoice.invoice_id)}/edit`}>
                Review &amp; correct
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
      </div>

      {/* KPI strip — hairline-divided, numbers never get their own box */}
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
                'truncate text-sm font-bold text-foreground',
                kpi.mono && 'font-mono tabular-nums',
              )}
              title={kpi.value}
            >
              {kpi.value}
            </span>
          </div>
        ))}
      </div>

      {/* Status banners — one-line, square edges */}
      {invoice.status === 'QB_CREATED' && (
        <div className="flex items-start gap-2 border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm dark:border-emerald-900/60 dark:bg-emerald-950/30">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <p className="text-foreground">
            <span className="font-medium">Invoice approved.</span>{' '}
            <span className="text-muted-foreground">
              Validated successfully and approved for payment processing.
            </span>
          </p>
        </div>
      )}

      {invoice.status === 'VALIDATED' && (
        <div className="flex items-start gap-2 border border-blue-200 bg-blue-50 px-3 py-2 text-sm dark:border-blue-900/60 dark:bg-blue-950/30">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-blue-600 dark:text-blue-400" />
          <p className="text-foreground">
            <span className="font-medium">Invoice under review.</span>{' '}
            <span className="text-muted-foreground">
              Submitted successfully and awaiting Axiom approval.
            </span>
          </p>
        </div>
      )}

      {needsAction && (
        <div className="flex items-start gap-2 border border-amber-200 bg-amber-50 px-3 py-2 text-sm dark:border-amber-900/60 dark:bg-amber-950/30">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="text-foreground">
            <span className="font-medium">
              {invoice.status === 'EXCEPTION' ? 'Validation issue found.' : 'Correction needed.'}
            </span>{' '}
            <span className="text-muted-foreground">
              {invoice.note
                ? `${invoice.note} Correct this same invoice and resubmit it.`
                : 'One or more invoice lines could not be matched. Correct this same invoice and resubmit it instead of creating a new one.'}
            </span>
            {invoice.linked_ticket_number && (
              <span className="ml-1 font-mono text-muted-foreground">
                ({invoice.linked_ticket_number})
              </span>
            )}
          </div>
        </div>
      )}

      {invoice.note && !needsAction && (
        <Card className="overflow-hidden p-0">
          <div className="border-b border-border bg-muted/40 px-3 py-2">
            <p className="ax-label text-foreground">Note</p>
          </div>
          <p className="whitespace-pre-wrap px-3 py-2 text-sm text-foreground">{invoice.note}</p>
        </Card>
      )}


      <div className="grid items-start gap-3 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {/* Line breakdown — dense, one row per week */}
          {invoice.lines.length > 0 && (
            <Card className="overflow-hidden p-0">
              <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
                <p className="ax-label text-foreground">Line breakdown</p>
                <span className="text-[11px] text-muted-foreground">
                  {invoice.lines.length} line{invoice.lines.length !== 1 ? 's' : ''}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40">
                    <tr className="text-left">
                      <th className="ax-label px-3 py-2">Week</th>
                      <th className="ax-label px-3 py-2">Candidate</th>
                      <th className="ax-label px-3 py-2 text-right">Hrs</th>
                      <th className="ax-label px-3 py-2 text-right">Rate</th>
                      <th className="ax-label px-3 py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {invoice.lines.map((line) => {
                      const hours = Number(line.hours_billed);
                      const safeHours = Number.isNaN(hours) ? 0 : hours;
                      return (
                        <tr key={line.invoice_line_id} className="hover:bg-muted/40">
                          <td className="whitespace-nowrap px-3 py-2 text-foreground">
                            {line.week_start && line.week_end
                              ? `${formatWorkspaceDate(line.week_start)} – ${formatWorkspaceDate(line.week_end)}`
                              : '—'}
                          </td>
                          <td
                            className="max-w-[14rem] truncate px-3 py-2 text-muted-foreground"
                            title={line.candidate_name ?? undefined}
                          >
                            {line.candidate_name || '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-foreground">
                            {Number.isInteger(safeHours) ? safeHours : safeHours.toFixed(1)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                            {formatMoney(Number(line.pay_rate))}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-foreground">
                            {formatMoney(Number(line.line_amount))}
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="border-t-2 border-border bg-muted/30 font-medium">
                      <td className="px-3 py-2 text-foreground" colSpan={2}>
                        Total
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-foreground">
                        {totalHours !== null
                          ? Number.isInteger(totalHours)
                            ? totalHours
                            : totalHours.toFixed(1)
                          : '—'}
                      </td>
                      <td className="px-3 py-2" />
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">
                        {formatInvoiceAmount(invoice.amount)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {/* Status & Activity tabs */}
          <Card className="overflow-hidden p-0">
            <Tabs
              defaultValue={
                invoice.payment_timeline && invoice.payment_timeline.length > 0
                  ? 'progression'
                  : 'activity'
              }
              className="w-full"
            >
              <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border bg-muted/40 p-0">
                <TabsTrigger
                  value="progression"
                  className="-mb-px flex-none rounded-none border-x-0 border-t-0 border-b-2 border-transparent px-3 py-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground shadow-none transition-colors hover:text-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
                >
                  Status progression
                </TabsTrigger>
                <TabsTrigger
                  value="activity"
                  className="-mb-px flex-none rounded-none border-x-0 border-t-0 border-b-2 border-transparent px-3 py-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground shadow-none transition-colors hover:text-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
                >
                  Activity
                </TabsTrigger>
              </TabsList>
              <TabsContent value="progression" className="m-0 p-3">
                {invoice.payment_timeline && invoice.payment_timeline.length > 0 ? (
                  <PaymentTimeline stages={invoice.payment_timeline} />
                ) : (
                  <div className="rounded-2xl border border-dashed border-border bg-card/30 px-4 py-6 text-sm text-muted-foreground">
                    No status progression details available yet.
                  </div>
                )}
              </TabsContent>
              <TabsContent value="activity" className="m-0 p-3">
                <InvoiceLifecycleTimeline events={invoice.lifecycle_events} audience="vendor" />
              </TabsContent>
            </Tabs>
          </Card>
        </div>

        <aside className="space-y-3">
          <Card className="overflow-hidden p-0">
            <div className="border-b border-border bg-muted/40 px-3 py-2">
              <p className="ax-label text-foreground">Details</p>
            </div>
            <dl className="divide-y divide-border text-sm">
              <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                <dt className="ax-label text-muted-foreground">Submitted</dt>
                <dd className="text-right font-medium text-foreground">
                  {formatInvoiceStatusDate(invoice.submitted_at ?? invoice.invoice_date)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                <dt className="ax-label text-muted-foreground">Invoice date</dt>
                <dd className="text-right font-medium text-foreground">
                  {formatInvoiceStatusDate(invoice.invoice_date)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                <dt className="ax-label text-muted-foreground">Period</dt>
                <dd className="text-right font-medium text-foreground">
                  {invoice.period_label ?? 'N/A'}
                </dd>
              </div>
            </dl>
          </Card>

          {attachments.length > 0 && (
            <Card className="overflow-hidden p-0">
              <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
                <p className="ax-label text-foreground">Attachments</p>
                <span className="text-[11px] text-muted-foreground">
                  {attachments.length} file{attachments.length !== 1 ? 's' : ''}
                </span>
              </div>
              <div className="p-3">
                <InvoiceAttachmentList
                  invoiceId={invoiceId}
                  files={attachments}
                  basePath="/api/vendor/invoices"
                />
              </div>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
