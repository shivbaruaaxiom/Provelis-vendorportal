'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileText,
  Paperclip,
  Receipt,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/common/StatusBadge';
import { InvoiceAttachmentList } from '@/components/invoices/invoice-attachment-list';
import { InvoiceLifecycleTimeline } from '@/components/invoices/invoice-lifecycle-timeline';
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

interface VendorInvoiceDetailPageClientProps {
  invoiceId: string;
  initialInvoice?: VendorInvoiceDetailItem | null;
  initialAttachments?: VendorInvoiceFileItem[];
  initialError?: string | null;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : null;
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
    return <Card className="p-6 text-sm text-muted-foreground">Loading invoice detail...</Card>;
  }

  if (!invoice) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline">
          <Link href="/vendor/invoice-status">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to invoice status
          </Link>
        </Button>
        <Card className="p-6 text-sm text-destructive">
          {errorMessage || 'Invoice detail is not available.'}
        </Card>
      </div>
    );
  }

  const needsAction = invoice.status === 'EXCEPTION' || invoice.status === 'CORRECTION_NEEDED';

  return (
    <div className="space-y-6">
      <div className="sticky top-0 z-20 -mx-4 border-b border-border bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button asChild variant="ghost" size="sm">
              <Link href="/vendor/invoice-status">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back to invoice status
              </Link>
            </Button>
            <div className="hidden h-6 w-px bg-border sm:block" />
            <div className="hidden sm:flex sm:items-center sm:gap-2">
              <Receipt className="h-4 w-4 text-muted-foreground" />
              <span className="font-semibold text-foreground">{invoice.vendor_invoice_number}</span>
              <StatusBadge
                status={mapVendorInvoiceStatusTone(invoice.status)}
                label={formatVendorInvoiceStatus(invoice.status)}
                size="sm"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {isFetching ? (
              <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
                Refreshing
              </p>
            ) : null}
            <div className="text-right">
              <p className="text-xs text-muted-foreground">Total</p>
              <p className="text-lg font-semibold leading-tight text-foreground">
                {formatInvoiceAmount(invoice.amount)}
              </p>
            </div>
            {needsAction && (
              <Button asChild size="sm">
                <Link href={`/vendor/invoice-status/${encodeURIComponent(invoice.invoice_id)}/edit`}>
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
        </div>
      </div>

      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">Invoice</p>
            <h1 className="mt-1 text-3xl font-semibold text-foreground">
              {invoice.vendor_invoice_number}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{invoice.period_label ?? 'N/A'}</p>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <StatusBadge
              status={mapVendorInvoiceStatusTone(invoice.status)}
              label={formatVendorInvoiceStatus(invoice.status)}
              size="sm"
            />
            <p className="text-3xl font-semibold text-foreground">
              {formatInvoiceAmount(invoice.amount)}
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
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
      </Card>

      {invoice.status === 'QB_CREATED' && (
        <div className="flex items-start gap-3 rounded-2xl border border-green-200 bg-green-50 p-4 dark:border-green-900/60 dark:bg-green-950/30">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-green-600 dark:text-green-400" />
          <div>
            <p className="text-sm font-medium text-foreground">Invoice approved</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Your invoice has been validated successfully and approved for payment processing.
            </p>
          </div>
        </div>
      )}

      {invoice.status === 'VALIDATED' && (
        <div className="flex items-start gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-900/60 dark:bg-blue-950/30">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
          <div>
            <p className="text-sm font-medium text-foreground">Invoice under review</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Your invoice has been submitted successfully and is currently awaiting Axiom approval.
            </p>
          </div>
        </div>
      )}

      {needsAction && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <p className="text-sm font-medium text-foreground">
              {invoice.status === 'EXCEPTION' ? 'Validation issue found' : 'Correction needed'}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {invoice.note
                ? `Details: ${invoice.note}. Correct this same invoice and resubmit it.`
                : 'One or more invoice lines could not be matched. Correct this same invoice and resubmit it instead of creating a new invoice.'}
            </p>
            {invoice.linked_ticket_number && (
              <p className="mt-2 text-sm text-muted-foreground">
                Linked ticket: {invoice.linked_ticket_number}
              </p>
            )}
          </div>
        </div>
      )}

      {invoice.note && !needsAction && (
        <Card className="p-4">
          <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">Note</p>
          <p className="mt-2 text-sm text-foreground">{invoice.note}</p>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card className="p-6">
            <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">
              Invoice journey
            </p>
            <h2 className="mt-1 text-lg font-semibold text-foreground">Status progression</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Follow the progress of this invoice from submission to its current state.
            </p>
            <div className="mt-5">
              <InvoiceLifecycleTimeline events={invoice.lifecycle_events} audience="vendor" />
            </div>
          </Card>
        </div>

        <aside className="space-y-6">
          <Card className="p-5">
            <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">Details</p>
            <dl className="mt-3 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Submitted</dt>
                <dd className="font-medium text-foreground text-right">
                  {formatInvoiceStatusDate(invoice.submitted_at ?? invoice.invoice_date)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Invoice date</dt>
                <dd className="font-medium text-foreground text-right">
                  {formatInvoiceStatusDate(invoice.invoice_date)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Period</dt>
                <dd className="font-medium text-foreground text-right">
                  {invoice.period_label ?? 'N/A'}
                </dd>
              </div>
            </dl>
          </Card>

          {attachments.length > 0 && (
            <Card className="p-5">
              <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">
                Attachments
              </p>
              <h2 className="mt-1 text-base font-semibold text-foreground">Files</h2>
              <div className="mt-3">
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
