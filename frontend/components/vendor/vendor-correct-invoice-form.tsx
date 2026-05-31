'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, Loader2, Paperclip, Upload } from 'lucide-react';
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
import { formatVendorValidationReason } from '@/lib/vendor-invoice-validation';
import { formatVendorInvoiceStatus } from '@/lib/vendor-invoice-status';
import type { VendorInvoiceDetailItem } from '@/lib/vendor-invoices';
import { formatMoney, formatWorkspaceDate } from '@/lib/vendor-workspace-shared';
import { useRouter } from 'next/navigation';

/* ------------------------------------------------------------------ */
/*  Types                                                               */
/* ------------------------------------------------------------------ */

interface BillingPeriodOption {
  billing_period_id: string;
  billing_frequency: string;
  period_label: string;
  period_year: number;
  period_sequence: number;
  period_start: string;
  period_end: string;
  scheduled_pay_date: string | null;
}

interface PeriodCorrectionLine {
  id: string;
  worker_id: string;
  candidate_name: string | null;
  qb_po_line_id: string | null;
  week_start: string;
  week_end: string;
  pay_rate: number;
}

interface VendorCorrectInvoiceFormProps {
  invoice: VendorInvoiceDetailItem;
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                             */
/* ------------------------------------------------------------------ */

function toNumber(value: string | number | null | undefined) {
  const numeric = typeof value === 'number' ? value : Number(value ?? 0);
  return Number.isNaN(numeric) ? 0 : numeric;
}

const BILLING_PERIOD_ERROR_CODES = new Set([
  'NO_MATCHING_PO_LINE',
  'NO_VALID_BILLING_BASIS',
  'BILLING_PERIOD_NOT_AVAILABLE',
  'DUPLICATE_BILLING_PERIOD',
  'PO_LINE_ALREADY_INVOICED',
]);

function hasBillingPeriodReasonCode(reasonCode: string | null | undefined): boolean {
  if (!reasonCode) return false;
  return reasonCode.split('|').some((code) => BILLING_PERIOD_ERROR_CODES.has(code.trim()));
}

function getUniqueWorkers(
  lines: VendorInvoiceDetailItem['lines']
): { worker_id: string; candidate_name: string | null }[] {
  const seen = new Set<string>();
  const workers: { worker_id: string; candidate_name: string | null }[] = [];
  for (const line of lines) {
    if (line.worker_id && !seen.has(line.worker_id)) {
      seen.add(line.worker_id);
      workers.push({ worker_id: line.worker_id, candidate_name: line.candidate_name });
    }
  }
  return workers;
}

/* ------------------------------------------------------------------ */
/*  Component                                                           */
/* ------------------------------------------------------------------ */

export function VendorCorrectInvoiceForm({ invoice }: VendorCorrectInvoiceFormProps) {
  const router = useRouter();

  /* ---- base form state ---- */
  const [invoiceNumber, setInvoiceNumber] = useState(invoice.vendor_invoice_number);
  const [hoursByLine, setHoursByLine] = useState<Record<string, string>>(
    Object.fromEntries(
      invoice.lines.map((line) => [line.invoice_line_id, String(toNumber(line.hours_billed))])
    )
  );
  const [documents, setDocuments] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  /* ---- billing period change state ---- */
  const hasBillingPeriodError = useMemo(
    () => invoice.lines.some((line) => hasBillingPeriodReasonCode(line.match_reason_code)),
    [invoice.lines]
  );

  const uniqueWorkers = useMemo(() => getUniqueWorkers(invoice.lines), [invoice.lines]);
  const canChangePeriod = hasBillingPeriodError && uniqueWorkers.length > 0;

  const [availablePeriods, setAvailablePeriods] = useState<BillingPeriodOption[]>([]);
  const [periodsLoading, setPeriodsLoading] = useState(false);
  const [selectedPeriodLabel, setSelectedPeriodLabel] = useState<string>('');
  const [replacementLines, setReplacementLines] = useState<PeriodCorrectionLine[]>([]);
  const [replacementHours, setReplacementHours] = useState<Record<string, string>>({});
  const [weeksLoading, setWeeksLoading] = useState(false);
  const [replacementInvoiceMonth, setReplacementInvoiceMonth] = useState<string>('');

  /* ---- fetch billing periods for primary worker on mount ---- */
  useEffect(() => {
    if (!canChangePeriod) return;
    const primaryWorker = uniqueWorkers[0];
    setPeriodsLoading(true);
    fetch(`/api/vendor/workers/${primaryWorker.worker_id}/billing-periods`)
      .then((r) => r.json())
      .then((data: { periods?: BillingPeriodOption[] }) => {
        setAvailablePeriods(data.periods ?? []);
      })
      .catch(() => setAvailablePeriods([]))
      .finally(() => setPeriodsLoading(false));
  }, [canChangePeriod, uniqueWorkers]);

  /* ---- fetch weeks for selected period ---- */
  useEffect(() => {
    if (!selectedPeriodLabel) return;
    setWeeksLoading(true);
    setReplacementLines([]);
    setReplacementHours({});

    Promise.all(
      uniqueWorkers.map(async (worker) => {
        const r = await fetch(
          `/api/vendor/workers/${worker.worker_id}/billing-periods/${encodeURIComponent(selectedPeriodLabel)}/weeks`
        );
        const data = (await r.json()) as {
          period_start?: string;
          weeks?: {
            id: string;
            qb_po_line_id: string | null;
            week_start: string;
            week_end: string;
            pay_rate: string | number | null;
          }[];
        };
        return { worker, data };
      })
    )
      .then((results) => {
        const lines: PeriodCorrectionLine[] = [];
        let periodStart: string | null = null;

        for (const { worker, data } of results) {
          if (data.period_start && !periodStart) {
            periodStart = data.period_start;
          }
          for (const week of data.weeks ?? []) {
            lines.push({
              id: week.id,
              worker_id: worker.worker_id,
              candidate_name: worker.candidate_name,
              qb_po_line_id: week.qb_po_line_id,
              week_start: week.week_start,
              week_end: week.week_end,
              pay_rate: toNumber(week.pay_rate),
            });
          }
        }

        setReplacementLines(lines);
        const initialHours: Record<string, string> = {};
        for (const line of lines) {
          initialHours[line.id] = '0';
        }
        setReplacementHours(initialHours);

        if (periodStart) {
          // Ensure YYYY-MM-01 format
          const iso = periodStart.split('T')[0];
          const parts = iso.split('-');
          setReplacementInvoiceMonth(`${parts[0]}-${parts[1]}-01`);
        }
      })
      .catch(() => {
        setReplacementLines([]);
      })
      .finally(() => setWeeksLoading(false));
  }, [selectedPeriodLabel, uniqueWorkers]);

  /* ---- totals ---- */
  const existingTotal = useMemo(
    () =>
      invoice.lines.reduce((sum, line) => {
        const hours = toNumber(hoursByLine[line.invoice_line_id]);
        const rate = toNumber(line.pay_rate);
        return sum + hours * rate;
      }, 0),
    [hoursByLine, invoice.lines]
  );

  const replacementTotal = useMemo(
    () =>
      replacementLines.reduce((sum, line) => {
        const hours = toNumber(replacementHours[line.id]);
        return sum + hours * line.pay_rate;
      }, 0),
    [replacementHours, replacementLines]
  );

  const isPeriodReplacement = canChangePeriod && selectedPeriodLabel !== '' && replacementLines.length > 0;
  const displayTotal = isPeriodReplacement ? replacementTotal : existingTotal;

  /* ---- submit ---- */
  async function handleSubmit() {
    if (isSubmitting) return;

    if (invoiceNumber.trim() === '') {
      setError('Invoice number is required.');
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const formData = new FormData();
      formData.set('invoice_number', invoiceNumber.trim());

      if (isPeriodReplacement) {
        const replacementLinesPayload = replacementLines
          .filter((line) => toNumber(replacementHours[line.id]) > 0)
          .map((line) => ({
            qb_po_line_id: line.qb_po_line_id,
            worker_id: line.worker_id,
            candidate_name_snapshot: line.candidate_name,
            week_start: line.week_start.split('T')[0],
            week_end: line.week_end.split('T')[0],
            hours_billed: toNumber(replacementHours[line.id]),
            pay_rate: line.pay_rate,
          }));

        if (replacementLinesPayload.length === 0) {
          setError('Enter hours for at least one billing line before resubmitting.');
          setIsSubmitting(false);
          return;
        }

        formData.set('lines_json', '[]');
        formData.set('replacement_lines_json', JSON.stringify(replacementLinesPayload));
        formData.set('invoice_month', replacementInvoiceMonth);
      } else {
        const lines = invoice.lines.map((line) => ({
          invoice_line_id: line.invoice_line_id,
          hours_billed: toNumber(hoursByLine[line.invoice_line_id]),
        }));
        if (!lines.some((line) => line.hours_billed > 0)) {
          setError('Enter hours for at least one weekly line before resubmitting.');
          setIsSubmitting(false);
          return;
        }
        formData.set('lines_json', JSON.stringify(lines));
      }

      documents.forEach((document) => {
        formData.append('documents', document);
        formData.append('document_types', 'SUPPORTING_DOCUMENTS');
      });

      const response = await fetch(
        `/api/vendor/invoices/${encodeURIComponent(invoice.invoice_id)}`,
        { method: 'PATCH', body: formData }
      );
      const payload = (await response.json().catch(() => null)) as
        | { detail?: string; invoice_id?: string }
        | null;

      if (!response.ok) {
        throw new Error(payload?.detail ?? 'Failed to resubmit invoice.');
      }

      router.push(`/vendor/invoice-status/${encodeURIComponent(invoice.invoice_id)}`);
      router.refresh();
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : 'Failed to resubmit invoice.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Render                                                              */
  /* ------------------------------------------------------------------ */

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="outline">
          <Link href={`/vendor/invoice-status/${encodeURIComponent(invoice.invoice_id)}`}>
            Back to invoice detail
          </Link>
        </Button>
        {invoice.linked_ticket_id && (
          <Button asChild variant="outline">
            <Link href={`/vendor/tickets/${encodeURIComponent(invoice.linked_ticket_id)}`}>
              Open linked ticket
            </Link>
          </Button>
        )}
      </div>

      {/* Title */}
      <section>
        <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">
          Vendor Correction
        </p>
        <h1 className="mt-2 text-3xl font-semibold text-foreground">
          Correct invoice {invoice.vendor_invoice_number}
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          {isPeriodReplacement
            ? 'Select the correct billing period below. New weekly lines will be generated for you to enter hours against.'
            : 'This invoice already exists in the system. Update the incorrect weekly hours below and resubmit the same invoice instead of creating a new one.'}
        </p>
      </section>

      {/* Invoice meta + warning */}
      <Card className="p-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">Invoice number</label>
            <Input
              value={invoiceNumber}
              onChange={(event) => setInvoiceNumber(event.target.value)}
              disabled={isSubmitting}
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">Current status</label>
            <div className="flex h-10 items-center rounded-md border border-input bg-muted/30 px-3 text-sm text-foreground">
              {formatVendorInvoiceStatus(invoice.status)}
            </div>
          </div>
        </div>

        {(invoice.note || invoice.linked_ticket_number) && (
          <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div>
                <p className="text-sm font-medium text-foreground">Resolve this existing invoice</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {invoice.note
                    ? `Validation details: ${invoice.note} `
                    : 'This invoice needs correction. '}
                  {invoice.linked_ticket_number
                    ? `Ticket ${invoice.linked_ticket_number} is tracking this issue.`
                    : 'A linked issue ticket will continue to track the correction.'}
                </p>
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* Billing period change — shown when lines have a billing-period error */}
      {canChangePeriod && (
        <Card className="p-6">
          <div className="flex items-start gap-3">
            <CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold text-foreground">Change billing period</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                The original billing period could not be validated. Select the correct billing
                period below. New weekly lines will replace the existing ones so you can enter
                the correct hours and resubmit.
              </p>

              <div className="mt-4 max-w-xs space-y-2">
                <label className="text-sm font-medium text-foreground">Billing period</label>
                {periodsLoading ? (
                  <div className="flex h-10 items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading periods…
                  </div>
                ) : availablePeriods.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No billing periods available.</p>
                ) : (
                  <Select
                    value={selectedPeriodLabel}
                    onValueChange={setSelectedPeriodLabel}
                    disabled={isSubmitting}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select a billing period" />
                    </SelectTrigger>
                    <SelectContent>
                      {availablePeriods.map((period) => (
                        <SelectItem key={period.billing_period_id} value={period.period_label}>
                          {period.period_label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Weekly billing lines */}
      <Card className="p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-foreground">Weekly billing lines</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {isPeriodReplacement
                ? `Lines for ${selectedPeriodLabel}. Enter hours for each week.`
                : 'Adjust the weekly hours. Rates stay fixed during the correction process.'}
            </p>
          </div>
          {weeksLoading ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : (
            <p className="text-sm text-muted-foreground">
              {isPeriodReplacement ? replacementLines.length : invoice.lines.length} weekly lines
            </p>
          )}
        </div>

        {/* Period-replacement lines */}
        {isPeriodReplacement && !weeksLoading && (
          <div className="mt-5 space-y-3">
            {replacementLines.map((line) => {
              const hours = toNumber(replacementHours[line.id]);
              const amount = hours * line.pay_rate;
              return (
                <div key={line.id} className="rounded-2xl border border-border bg-background p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-medium text-foreground">
                        {line.candidate_name ?? 'Candidate'}
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {formatWorkspaceDate(line.week_start)} –{' '}
                        {formatWorkspaceDate(line.week_end)}
                      </p>
                    </div>
                    <div className="grid min-w-[280px] gap-3 sm:grid-cols-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
                          Hours
                        </label>
                        <Input
                          type="number"
                          min="0"
                          step="0.25"
                          value={replacementHours[line.id] ?? ''}
                          onChange={(event) =>
                            setReplacementHours((current) => ({
                              ...current,
                              [line.id]: event.target.value,
                            }))
                          }
                          disabled={isSubmitting}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
                          Rate
                        </label>
                        <div className="rounded-md border border-input bg-muted/30 px-3 py-2 text-sm text-foreground">
                          {formatMoney(line.pay_rate)}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
                          Amount
                        </label>
                        <div className="rounded-md border border-input bg-background px-3 py-2 text-sm font-medium text-foreground">
                          {formatMoney(amount)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Period-change selected but weeks still loading */}
        {canChangePeriod && selectedPeriodLabel && weeksLoading && (
          <div className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading weekly lines for {selectedPeriodLabel}…
          </div>
        )}

        {/* Existing lines — shown when not doing a period replacement */}
        {!isPeriodReplacement && !weeksLoading && (
          <div className="mt-5 space-y-3">
            {invoice.lines.map((line) => {
              const hours = toNumber(hoursByLine[line.invoice_line_id]);
              const amount = hours * toNumber(line.pay_rate);
              const hasIssue =
                line.match_status !== 'MATCHED' && line.match_status !== 'EXCEPTION_APPROVED';

              return (
                <div
                  key={line.invoice_line_id}
                  className={`rounded-2xl border p-4 ${
                    hasIssue
                      ? 'border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/20'
                      : 'border-border bg-background'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-medium text-foreground">
                        {line.candidate_name ?? invoice.worker_names ?? 'Candidate'}
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {formatWorkspaceDate(line.week_start)} –{' '}
                        {formatWorkspaceDate(line.week_end)}
                      </p>
                      {line.match_reason_code && (
                        <p className="mt-2 text-xs font-medium uppercase tracking-[0.16em] text-amber-700 dark:text-amber-300">
                          {formatVendorValidationReason(line.match_reason_code) ??
                            line.match_reason_code}
                        </p>
                      )}
                    </div>
                    <div className="grid min-w-[280px] gap-3 sm:grid-cols-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
                          Hours
                        </label>
                        <Input
                          type="number"
                          min="0"
                          step="0.25"
                          value={hoursByLine[line.invoice_line_id] ?? ''}
                          onChange={(event) =>
                            setHoursByLine((current) => ({
                              ...current,
                              [line.invoice_line_id]: event.target.value,
                            }))
                          }
                          disabled={isSubmitting}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
                          Rate
                        </label>
                        <div className="rounded-md border border-input bg-muted/30 px-3 py-2 text-sm text-foreground">
                          {formatMoney(line.pay_rate)}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
                          Amount
                        </label>
                        <div className="rounded-md border border-input bg-background px-3 py-2 text-sm font-medium text-foreground">
                          {formatMoney(amount)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Supporting documents */}
      <Card className="p-6">
        <div className="flex items-start gap-3">
          <Upload className="mt-1 h-5 w-5 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-foreground">Supporting documents</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Optional. Add revised timesheets or backup for the linked ticket review.
            </p>
            <input
              type="file"
              multiple
              className="mt-4 block w-full text-sm text-muted-foreground file:mr-4 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:text-sm file:font-medium file:text-primary-foreground hover:file:bg-primary/90"
              disabled={isSubmitting}
              onChange={(event) => {
                const selectedFiles = Array.from(event.target.files ?? []);
                setDocuments(selectedFiles);
              }}
            />
            {documents.length > 0 && (
              <div className="mt-4 space-y-2">
                {documents.map((document) => (
                  <div
                    key={`${document.name}-${document.lastModified}-${document.size}`}
                    className="flex items-center gap-2 text-sm text-muted-foreground"
                  >
                    <Paperclip className="h-4 w-4" />
                    <span>{document.name}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Total + submit */}
      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">Corrected invoice total</p>
            <p className="mt-2 text-3xl font-semibold text-foreground">
              {formatMoney(displayTotal)}
            </p>
          </div>
          <Button onClick={handleSubmit} disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Resubmitting...
              </>
            ) : (
              'Resubmit corrected invoice'
            )}
          </Button>
        </div>
        {error && <p className="mt-4 text-sm text-destructive">{error}</p>}
      </Card>
    </div>
  );
}
