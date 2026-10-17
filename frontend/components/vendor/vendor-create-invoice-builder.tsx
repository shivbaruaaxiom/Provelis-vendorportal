'use client';

import { withBasePath } from '@/lib/base-path';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowDownAZ,
  ArrowLeft,
  ArrowRight,
  ArrowUpAZ,
  CalendarDays,
  CheckCircle2,
  Loader2,
  Paperclip,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  formatMoney,
  formatWorkspaceDate,
  type VendorWorkerItem,
} from '@/lib/vendor-workspace-shared';
import { cn } from '@/lib/utils';
import { useVendorComplianceEligibility } from '@/features/compliance/vendor/hooks/use-vendor-compliance-eligibility';
import { type ComplianceEligibilityResponse } from '@/features/compliance/vendor/types';
import { useVendorBillingPeriods } from '@/features/invoices/vendor/hooks/use-vendor-billing-periods';
import { useVendorBillingWeeks } from '@/features/invoices/vendor/hooks/use-vendor-billing-weeks';
import {
  type VendorBillingPeriodOption,
  type VendorBillingWeek,
} from '@/features/invoices/vendor/types';
import { useVendorWorkers } from '@/features/workers/vendor/hooks/use-vendor-workers';

/* ------------------------------------------------------------------ */
/*  Types                                                             */
/* ------------------------------------------------------------------ */

interface VendorCreateInvoiceBuilderProps {
  billingMonth: string;
  error: string | null;
  workers: VendorWorkerItem[];
}

type DocumentType =
  | 'INVOICE_PDF'
  | 'SUPPORTING_TIMESHEETS'
  | 'TIMESHEET_ATTACHMENTS'
  | 'SUPPORTING_DOCUMENTS';

interface UploadedDocument {
  file: File;
  type: DocumentType;
}

type BillingWeek = VendorBillingWeek;
type BillingPeriodOption = VendorBillingPeriodOption;

const DOCUMENT_TYPE_OPTIONS: { value: DocumentType; label: string }[] = [
  { value: 'INVOICE_PDF', label: 'Invoice PDF' },
  { value: 'SUPPORTING_TIMESHEETS', label: 'Supporting Timesheets' },
  { value: 'TIMESHEET_ATTACHMENTS', label: 'Timesheet Attachments' },
  { value: 'SUPPORTING_DOCUMENTS', label: 'Supporting Documents' },
];

const ACCEPTED_DOCUMENT_EXTENSIONS = [
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.csv',
  '.png',
  '.jpg',
  '.jpeg',
];

const DOCUMENT_ACCEPT_ATTRIBUTE = ACCEPTED_DOCUMENT_EXTENSIONS.join(',');

const WIZARD_STEPS = [
  { id: 1, label: 'Candidate' },
  { id: 2, label: 'Billing period' },
  { id: 3, label: 'Invoice details' },
  { id: 4, label: 'Review & submit' },
] as const;

/* ------------------------------------------------------------------ */
/*  Helpers                                                           */
/* ------------------------------------------------------------------ */

function toCurrencyNumber(value: string | number | null) {
  const numeric = typeof value === 'number' ? value : Number(value ?? 0);
  return Number.isNaN(numeric) ? 0 : numeric;
}

function formatDocumentType(type: DocumentType) {
  return DOCUMENT_TYPE_OPTIONS.find((option) => option.value === type)?.label || type;
}

function getDocumentFilePath(file: File) {
  return file.webkitRelativePath || file.name;
}

function getDocumentFileKey(file: File, type: DocumentType) {
  return `${getDocumentFilePath(file)}-${file.lastModified}-${file.size}-${type}`;
}

function isAcceptedDocumentFile(file: File) {
  const fileName = file.name.toLowerCase();
  return ACCEPTED_DOCUMENT_EXTENSIONS.some((extension) => fileName.endsWith(extension));
}

function formatBillingPeriodLabel(periodKey: string) {
  const [monthAbbrev, yearSuffix] = periodKey.split('-');
  const monthIndex = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(monthAbbrev);
  const fullYear = Number(`20${yearSuffix}`);
  if (monthIndex < 0 || Number.isNaN(fullYear)) {
    return periodKey;
  }
  return new Date(fullYear, monthIndex, 1).toLocaleString('default', {
    month: 'long',
    year: 'numeric',
  });
}

function formatBillingMonthLabel(period: BillingPeriodOption) {
  return new Date(period.period_year, period.period_sequence - 1, 1).toLocaleString('default', {
    month: 'long',
    year: 'numeric',
  });
}

function getTodayDateInputValue() {
  const today = new Date();
  return formatDateInputValue(today);
}

function formatDateInputValue(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseInvoiceDate(value: string) {
  if (!value) return undefined;
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function formatInvoiceDateLabel(value: string) {
  if (!value) return '—';
  const date = parseInvoiceDate(value);
  if (!date) {
    return value;
  }
  return date.toLocaleDateString();
}

/* ------------------------------------------------------------------ */
/*  Shared bits — one-line panel header                               */
/* ------------------------------------------------------------------ */

/** Slim one-line card header — ax-label title, optional count/meta inline. */
function PanelHeader({ title, meta }: { title: string; meta?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
      <p className="ax-label text-foreground">{title}</p>
      {meta ? <span className="text-[11px] text-muted-foreground">{meta}</span> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Upload Zone                                                       */
/* ------------------------------------------------------------------ */

function UploadZone({
  description,
  documents,
  selectedType,
  onTypeChange,
  onFilesAdded,
  onFileRemoved,
}: {
  description: string;
  documents: UploadedDocument[];
  selectedType: DocumentType;
  onTypeChange: (value: DocumentType) => void;
  onFilesAdded: (files: FileList | File[]) => void;
  onFileRemoved: (fileKey: string) => void;
}) {
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function handleFilesAdded(files: FileList) {
    const selectedFiles = Array.from(files);
    if (selectedFiles.length > 0) {
      onFilesAdded(selectedFiles);
    }
  }

  return (
    <div className="space-y-3 p-3">
      <p className="text-sm text-muted-foreground">{description}</p>

      <input
        ref={fileInputRef}
        type="file"
        className="sr-only"
        multiple
        accept={DOCUMENT_ACCEPT_ATTRIBUTE}
        onChange={(event) => {
          if (event.target.files?.length) {
            handleFilesAdded(event.target.files);
          }
          event.currentTarget.value = '';
        }}
      />

      {/* Doc-type + browse on one toolbar line — no big icon tile */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1.5">
          <label className="ax-label text-muted-foreground">Document type</label>
          <Select value={selectedType} onValueChange={(value) => onTypeChange(value as DocumentType)}>
            <SelectTrigger className="h-9 w-full sm:w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DOCUMENT_TYPE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload className="mr-1.5 size-4" />
          Browse files
        </Button>
      </div>

      <div
        className={cn(
          'flex items-center justify-center border border-dashed px-3 py-4 text-center text-xs transition-colors',
          isDragging
            ? 'border-primary bg-primary/5 text-foreground'
            : 'border-border bg-muted/20 text-muted-foreground',
        )}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          setIsDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          if (event.dataTransfer.files.length > 0) {
            handleFilesAdded(event.dataTransfer.files);
          }
        }}
      >
        Drag and drop files here, or use Browse. Accepts PDF, DOC, XLS, CSV, and images.
      </div>

      {documents.length > 0 && (
        <div className="overflow-hidden border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40">
              <tr className="text-left">
                <th className="ax-label px-3 py-2">File</th>
                <th className="ax-label px-3 py-2">Type</th>
                <th className="ax-label px-3 py-2 text-right">Size</th>
                <th className="ax-label px-3 py-2 text-right" aria-label="Remove" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {documents.map(({ file, type }) => (
                <tr key={getDocumentFileKey(file, type)} className="hover:bg-muted/40">
                  <td
                    className="max-w-[16rem] truncate px-3 py-2 font-medium text-foreground"
                    title={getDocumentFilePath(file)}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />
                      {getDocumentFilePath(file)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                    {formatDocumentType(type)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                    {(file.size / 1024 / 1024).toFixed(2)} MB
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <button
                      type="button"
                      className="p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      onClick={() => onFileRemoved(getDocumentFileKey(file, type))}
                      aria-label={`Remove ${file.name}`}
                    >
                      <X className="size-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Wizard Stepper — hairline-divided strip, square edges             */
/* ------------------------------------------------------------------ */

function WizardStepper({
  currentStep,
  furthestStep,
  onStepClick,
}: {
  currentStep: number;
  furthestStep: number;
  onStepClick: (step: number) => void;
}) {
  return (
    <div className="flex items-stretch overflow-hidden border border-border bg-card">
      {WIZARD_STEPS.map((step) => {
        const isActive = step.id === currentStep;
        const isCompleted = step.id < currentStep;
        const isReachable = step.id <= furthestStep;
        return (
          <button
            key={step.id}
            type="button"
            disabled={!isReachable}
            onClick={() => isReachable && onStepClick(step.id)}
            className={cn(
              'flex flex-1 items-center gap-2 border-r border-border px-3 py-2 text-left text-xs transition-colors last:border-r-0',
              isActive
                ? 'bg-primary text-primary-foreground'
                : isReachable
                  ? 'text-foreground hover:bg-muted/50'
                  : 'cursor-not-allowed text-muted-foreground',
            )}
          >
            <span
              className={cn(
                'flex size-5 shrink-0 items-center justify-center border text-[11px] font-bold tabular-nums',
                isActive
                  ? 'border-primary-foreground/40'
                  : isCompleted
                    ? 'border-primary text-primary'
                    : 'border-border',
              )}
            >
              {isCompleted ? <CheckCircle2 className="size-3.5" /> : step.id}
            </span>
            <span className="hidden font-medium uppercase tracking-[0.1em] sm:inline">
              {step.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main Component                                                    */
/* ------------------------------------------------------------------ */

export function VendorCreateInvoiceBuilder({
  error,
  workers: apiWorkers,
}: VendorCreateInvoiceBuilderProps) {
  const router = useRouter();
  const initialWorkers = apiWorkers.length > 0 ? apiWorkers : undefined;
  const workersQuery = useVendorWorkers(initialWorkers);
  const complianceQuery = useVendorComplianceEligibility();
  const sourceWorkers = workersQuery.data ?? apiWorkers;
  const isLoadingWorkers = workersQuery.isPending && sourceWorkers.length === 0;
  const workerLoadError =
    error ?? (workersQuery.error instanceof Error ? workersQuery.error.message : null);

  // --- Wizard ---
  const [wizardStep, setWizardStep] = useState<number>(1);
  const [furthestStep, setFurthestStep] = useState<number>(1);

  // --- Step 1: Candidate selection ---
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [candidateSearch, setCandidateSearch] = useState('');
  const [debouncedCandidateSearch, setDebouncedCandidateSearch] = useState('');
  const [candidateSortDir, setCandidateSortDir] = useState<'asc' | 'desc'>('asc');

  useEffect(() => {
    const handle = setTimeout(() => {
      setDebouncedCandidateSearch(candidateSearch);
    }, 180);
    return () => clearTimeout(handle);
  }, [candidateSearch]);

  // --- Step 2: Billing period ---
  const [selectedBillingPeriod, setSelectedBillingPeriod] = useState<string | null>(null);
  const billingPeriodsQuery = useVendorBillingPeriods(selectedWorkerId);
  const billingWeeksQuery = useVendorBillingWeeks(selectedWorkerId, selectedBillingPeriod);
  const availableBillingPeriods = billingPeriodsQuery.data ?? [];
  const billingWeeks = billingWeeksQuery.data ?? [];
  const loadingPeriods = billingPeriodsQuery.isLoading || billingPeriodsQuery.isFetching;
  const loadingBillingWeeks = billingWeeksQuery.isLoading || billingWeeksQuery.isFetching;
  const billingWeeksError =
    billingWeeksQuery.error instanceof Error ? billingWeeksQuery.error.message : null;

  // --- Step 3: Invoice details & hours ---
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(getTodayDateInputValue);
  const [vendorNote, setVendorNote] = useState('');
  const [hoursByLine, setHoursByLine] = useState<Record<string, string>>({});

  // --- Documents ---
  const [selectedDocumentType, setSelectedDocumentType] = useState<DocumentType>('INVOICE_PDF');
  const [documents, setDocuments] = useState<UploadedDocument[]>([]);

  // --- Submission ---
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [isSubmitConfirmOpen, setIsSubmitConfirmOpen] = useState(false);
  const [isComplianceDialogOpen, setIsComplianceDialogOpen] = useState(false);
  const [errorDialog, setErrorDialog] = useState<{ title: string; message: string; existingInvoiceId?: string } | null>(null);
  const [submissionResult, setSubmissionResult] = useState<{
    invoiceId: string;
    invoiceNumber: string;
    candidateName: string;
    billingPeriod: string;
    total: number;
    processingStatus: string;
    processingMessage: string | null;
    qbBillId: string | null;
  } | null>(null);

  // --- Derived data ---
  const selectedWorker = sourceWorkers.find((w) => w.worker_id === selectedWorkerId) ?? null;
  const selectedBillingPeriodOption =
    availableBillingPeriods.find((period) => period.period_label === selectedBillingPeriod) ?? null;
  const availableRecentBillingPeriods = useMemo(
    () =>
      availableBillingPeriods
        .slice()
        .sort((left, right) => {
          if (left.period_year !== right.period_year) {
            return right.period_year - left.period_year;
          }
          return right.period_sequence - left.period_sequence;
        }),
    [availableBillingPeriods]
  );

  const filteredWorkers = useMemo(() => {
    const query = debouncedCandidateSearch.trim().toLowerCase();
    const base = !query
      ? sourceWorkers
      : sourceWorkers.filter((worker) => {
        const name = worker.display_name?.toLowerCase() ?? '';
        const externalId = worker.external_worker_id?.toLowerCase() ?? '';
        return name.includes(query) || externalId.includes(query);
      });
    const sorted = base.slice().sort((a, b) => {
      const nameA = a.display_name?.toLowerCase() ?? '';
      const nameB = b.display_name?.toLowerCase() ?? '';
      return nameA.localeCompare(nameB);
    });
    return candidateSortDir === 'asc' ? sorted : sorted.reverse();
  }, [sourceWorkers, debouncedCandidateSearch, candidateSortDir]);

  const isSearchPending = candidateSearch !== debouncedCandidateSearch;

  const total = useMemo(
    () =>
      billingWeeks.reduce((sum, week) => {
        const hours = Number(hoursByLine[week.id] || 0);
        const safeHours = Number.isNaN(hours) ? 0 : hours;
        const weekRate = toCurrencyNumber(week.pay_rate);
        return sum + safeHours * weekRate;
      }, 0),
    [billingWeeks, hoursByLine]
  );

  const totalHours = useMemo(
    () =>
      billingWeeks.reduce((sum, week) => {
        const hours = Number(hoursByLine[week.id] || 0);
        return sum + (Number.isNaN(hours) ? 0 : hours);
      }, 0),
    [billingWeeks, hoursByLine]
  );

  const hasHours = totalHours > 0;
  const hasDocuments = documents.length > 0;
  const invoiceDateMax = getTodayDateInputValue();
  const selectedInvoiceDate = parseInvoiceDate(invoiceDate);
  const invoiceDateMaxDate = parseInvoiceDate(invoiceDateMax);

  // --- Step completion flags ---
  const step1Complete = !!selectedWorkerId;
  const step2Complete = !!selectedBillingPeriod;
  const step3Complete = !!invoiceNumber.trim() && !!invoiceDate && hasHours && hasDocuments;
  const complianceEligibility = complianceQuery.data as ComplianceEligibilityResponse | undefined;
  const isLoadingCompliance = complianceQuery.isLoading || complianceQuery.isFetching;
  const complianceEligibilityError =
    complianceQuery.error instanceof Error ? complianceQuery.error.message : null;
  const complianceCanSubmitInvoice = complianceEligibility?.can_submit_invoice === true;
  const complianceBlocksInvoice = complianceEligibility?.can_submit_invoice === false;
  const complianceBlockerCount = complianceEligibility?.blockers.length ?? 0;

  async function refreshComplianceEligibility() {
    const result = await complianceQuery.refetch();
    return result.data as ComplianceEligibilityResponse | undefined;
  }

  useEffect(() => {
    if (complianceBlocksInvoice || complianceEligibilityError) {
      setWizardStep(1);
      setFurthestStep(1);
    }
  }, [complianceBlocksInvoice, complianceEligibilityError]);

  // --- Reset downstream state when billing period changes ---
  useEffect(() => {
    setHoursByLine({});
  }, [selectedBillingPeriod, selectedWorkerId]);

  // --- Candidate selection handler ---
  function handleSelectCandidate(workerId: string) {
    if (workerId === selectedWorkerId) return;
    setSelectedWorkerId(workerId);
    setSelectedBillingPeriod(null);
    setInvoiceNumber('');
    setInvoiceDate(getTodayDateInputValue());
    setVendorNote('');
    setHoursByLine({});
    setDocuments([]);
    setErrorDialog(null);
    setFurthestStep(1);
  }

  // --- Navigation ---
  function canAdvanceFrom(step: number) {
    if (step === 1) return step1Complete && complianceCanSubmitInvoice;
    if (step === 2) return step2Complete;
    if (step === 3) return step3Complete;
    return true;
  }

  function goNext() {
    if (!canAdvanceFrom(wizardStep)) return;
    const next = Math.min(wizardStep + 1, WIZARD_STEPS.length);
    setWizardStep(next);
    setFurthestStep((f) => Math.max(f, next));
  }

  function goBack() {
    setWizardStep((s) => Math.max(1, s - 1));
  }

  function goToStep(step: number) {
    if (step <= furthestStep) setWizardStep(step);
  }

  // --- Document helpers ---
  function addDocuments(
    existingDocuments: UploadedDocument[],
    incoming: FileList | File[],
    documentType: DocumentType
  ) {
    const nextDocuments = Array.from(incoming)
      .filter(isAcceptedDocumentFile)
      .map((file) => ({
        file,
        type: documentType,
      }));
    const deduped = new Map<string, UploadedDocument>();
    [...existingDocuments, ...nextDocuments].forEach((doc) => {
      deduped.set(getDocumentFileKey(doc.file, doc.type), doc);
    });
    return Array.from(deduped.values());
  }

  // --- Submit handler ---
  async function handleSubmitInvoice() {
    if (isSubmitting || isValidating) return;

    if (!selectedWorkerId || !selectedBillingPeriod || !invoiceNumber.trim() || !invoiceDate || !hasHours || !hasDocuments) {
      setErrorDialog({
        title: 'Incomplete submission',
        message: 'Please complete all required fields before submitting.',
      });
      return;
    }

    if (invoiceDate > invoiceDateMax) {
      setErrorDialog({
        title: 'Invalid invoice date',
        message: 'Invoice date cannot be in the future.',
      });
      return;
    }

    const invoiceLines = billingWeeks
      .map((week) => {
        const hours = Number(hoursByLine[week.id] || 0);
        const safeHours = Number.isNaN(hours) ? 0 : hours;
        return {
          qb_po_line_id: week.qb_po_line_id,
          worker_id: selectedWorkerId,
          candidate_name_snapshot: selectedWorker?.display_name ?? null,
          week_start: week.week_start,
          week_end: week.week_end,
          hours_billed: safeHours,
          pay_rate: toCurrencyNumber(week.pay_rate),
        };
      })
      .filter((line) => line.hours_billed > 0);

    if (invoiceLines.length === 0) {
      setErrorDialog({
        title: 'No hours entered',
        message: 'Enter hours for at least one week before submitting.',
      });
      return;
    }

    const eligibility = await refreshComplianceEligibility();
    if (!eligibility?.can_submit_invoice) {
      setIsSubmitConfirmOpen(false);
      setIsComplianceDialogOpen(true);
      return;
    }

    setIsValidating(true);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    setIsValidating(false);

    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.set('invoice_number', invoiceNumber.trim());
      formData.set('invoice_date', invoiceDate);
      formData.set(
        'invoice_month',
        `${selectedBillingPeriodOption?.period_year ?? new Date().getFullYear()}-${String(
          selectedBillingPeriodOption?.period_sequence ?? 1
        ).padStart(2, '0')}-01`
      );
      formData.set('vendor_note', vendorNote.trim());
      formData.set('lines_json', JSON.stringify(invoiceLines));
      documents.forEach((document) => {
        formData.append('documents', document.file);
        formData.append('document_types', document.type);
      });

      const response = await fetch(withBasePath('/api/vendor/invoices'), {
        method: 'POST',
        body: formData,
      });
      const payload = (await response.json().catch(() => null)) as {
        detail?: string | { message?: string; existing_invoice_id?: string };
      } | null;

      if (!response.ok) {
        const rawDetail = payload?.detail;
        const isStructured = typeof rawDetail === 'object' && rawDetail !== null;
        const message = isStructured
          ? (rawDetail.message ?? 'Failed to submit invoice.')
          : (rawDetail ?? 'Failed to submit invoice.');
        const existingInvoiceId = isStructured ? rawDetail.existing_invoice_id : undefined;
        setErrorDialog({
          title:
            response.status === 409
              ? 'Invoice already exists'
              : response.status === 403
                ? 'Compliance approval required'
                : 'Submission failed',
          message,
          existingInvoiceId,
        });
        return;
      }

      const result = payload as {
        invoice_id?: string;
        vendor_invoice_number?: string;
        status?: string;
        processing_message?: string | null;
        qb_bill_id?: string | null;
      } | null;
      setSubmissionResult({
        invoiceId: result?.invoice_id ?? '',
        invoiceNumber: result?.vendor_invoice_number ?? invoiceNumber.trim(),
        candidateName: selectedWorker?.display_name ?? '',
        billingPeriod: selectedBillingPeriod!,
        total,
        processingStatus: result?.status ?? 'SUBMITTED',
        processingMessage: result?.processing_message ?? null,
        qbBillId: result?.qb_bill_id ?? null,
      });
    } catch {
      setErrorDialog({
        title: 'Submission failed',
        message: 'An unexpected error occurred. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleOpenSubmitConfirm() {
    if (isSubmitting || isValidating) return;

    if (!selectedWorkerId || !selectedBillingPeriod || !invoiceNumber.trim() || !invoiceDate || !hasHours || !hasDocuments) {
      setErrorDialog({
        title: 'Incomplete submission',
        message: 'Please complete all required fields before submitting.',
      });
      return;
    }

    if (invoiceDate > invoiceDateMax) {
      setErrorDialog({
        title: 'Invalid invoice date',
        message: 'Invoice date cannot be in the future.',
      });
      return;
    }

    const invoiceLines = billingWeeks.filter((week) => {
      const hours = Number(hoursByLine[week.id] || 0);
      return !Number.isNaN(hours) && hours > 0;
    });

    if (invoiceLines.length === 0) {
      setErrorDialog({
        title: 'No hours entered',
        message: 'Enter hours for at least one week before submitting.',
      });
      return;
    }

    const eligibility = await refreshComplianceEligibility();
    if (!eligibility?.can_submit_invoice) {
      setIsComplianceDialogOpen(true);
      return;
    }

    setIsSubmitConfirmOpen(true);
  }

  // --- Reset form for creating another invoice ---
  function handleCreateAnother() {
    setSubmissionResult(null);
    setIsSubmitConfirmOpen(false);
    setSelectedWorkerId(null);
    setSelectedBillingPeriod(null);
    setInvoiceNumber('');
    setInvoiceDate(getTodayDateInputValue());
    setVendorNote('');
    setHoursByLine({});
    setDocuments([]);
    setErrorDialog(null);
    setCandidateSearch('');
    setWizardStep(1);
    setFurthestStep(1);
  }

  // --- Success screen ---
  if (submissionResult) {
    const detailHref = submissionResult.invoiceId
      ? `/vendor/invoice-status/${encodeURIComponent(submissionResult.invoiceId)}`
      : '/vendor/invoice-status';
    const isException = submissionResult.processingStatus === 'EXCEPTION';
    const statusLabel =
      submissionResult.processingStatus === 'QB_CREATED'
        ? 'Approved'
        : submissionResult.processingStatus === 'EXCEPTION'
          ? 'Needs review'
          : submissionResult.processingStatus === 'VALIDATED'
            ? 'Pending approval'
            : 'Submitted';
    const statusTone =
      submissionResult.processingStatus === 'QB_CREATED'
        ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400'
        : isException
          ? 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400'
          : 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-400';
    const nextText =
      submissionResult.processingStatus === 'QB_CREATED'
        ? 'Moving through the approval process according to your vendor terms.'
        : isException
          ? 'Axiom will review it and raise a portal ticket if a correction is needed.'
          : 'Track its status any time on the invoice status page.';

    return (
      <div className="mx-auto max-w-2xl space-y-3">
        {/* Slim status header row */}
        <div className="flex items-center gap-2 border border-border bg-card px-3 py-2">
          {isException ? (
            <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />
          ) : (
            <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
          )}
          <p className="text-sm font-medium text-foreground">Invoice submitted</p>
          <span
            className={cn(
              'ml-auto inline-flex items-center border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide',
              statusTone,
            )}
          >
            {statusLabel}
          </span>
        </div>

        {/* KPI strip — no big number panels */}
        <div className="flex flex-wrap items-stretch border border-border bg-card">
          {[
            { label: 'Invoice', value: submissionResult.invoiceNumber, mono: true },
            { label: 'Candidate', value: submissionResult.candidateName || '—' },
            { label: 'Period', value: formatBillingPeriodLabel(submissionResult.billingPeriod) },
            { label: 'Total', value: formatMoney(submissionResult.total), mono: true },
          ].map((cell) => (
            <div
              key={cell.label}
              className="flex min-w-0 items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0"
            >
              <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                {cell.label}
              </span>
              <span
                className={cn(
                  'truncate text-sm font-bold text-foreground',
                  cell.mono && 'font-mono tabular-nums',
                )}
              >
                {cell.value}
              </span>
            </div>
          ))}
        </div>

        <p className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Next:</span> {nextText}
        </p>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => {
              router.push(detailHref);
              router.refresh();
            }}
          >
            <ArrowRight className="mr-1.5 size-4" />
            View invoice
          </Button>
          <Button size="sm" variant="outline" onClick={handleCreateAnother}>
            <Plus className="mr-1.5 size-4" />
            Create another invoice
          </Button>
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------------ */
  /*  Step renderers                                                    */
  /* ------------------------------------------------------------------ */

  function renderStep1() {
    return (
      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
          <p className="ax-label text-foreground">Select candidate</p>
          <div className="flex items-center gap-3">
            {!isLoadingCompliance && complianceCanSubmitInvoice && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="size-3.5" />
                Compliance approved
              </span>
            )}
            {sourceWorkers.length > 0 && (
              <span className="text-[11px] text-muted-foreground">
                {filteredWorkers.length} of {sourceWorkers.length}
              </span>
            )}
          </div>
        </div>
        <div className="space-y-3 p-3">
          {/* Compliance status — only the actionable states get a row */}
          {isLoadingCompliance ? (
            <div className="flex items-center gap-2 border border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Checking compliance status…
            </div>
          ) : !complianceCanSubmitInvoice ? (
            <div className="flex flex-col gap-2 border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <p>
                  <span className="font-semibold">Compliance approval required.</span>{' '}
                  {complianceEligibilityError ||
                    `${complianceBlockerCount} required document${complianceBlockerCount === 1 ? '' : 's'} need approval.`}{' '}
                  You can select a candidate but cannot continue until approved.
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="border-amber-300 bg-background/80"
                  onClick={() => void refreshComplianceEligibility()}
                >
                  Recheck
                </Button>
                <Button size="sm" onClick={() => router.push('/vendor/compliance-documents')}>
                  Compliance docs
                </Button>
              </div>
            </div>
          ) : null}

          {workerLoadError && <p className="text-sm text-destructive">{workerLoadError}</p>}

          {isLoadingWorkers && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading candidates…
            </p>
          )}

          {!isLoadingWorkers && !workerLoadError && sourceWorkers.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No candidates are currently available for invoicing.
            </p>
          )}

          {!isLoadingWorkers && sourceWorkers.length > 0 && (
            <>
              {/* Toolbar: short search + sort toggle on one line */}
              <div className="flex items-center gap-2">
                <div className="relative w-full sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={candidateSearch}
                    onChange={(e) => setCandidateSearch(e.target.value)}
                    placeholder="Search by name or worker ID"
                    className="pl-9 pr-9"
                    aria-label="Search candidates"
                  />
                  {candidateSearch && (
                    <button
                      type="button"
                      onClick={() => setCandidateSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      aria-label="Clear search"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setCandidateSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                  }
                  className="flex h-9 shrink-0 items-center gap-1.5 border border-border bg-background px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  title={`Name: ${candidateSortDir === 'asc' ? 'A–Z' : 'Z–A'}`}
                >
                  {candidateSortDir === 'asc' ? (
                    <ArrowDownAZ className="size-4" />
                  ) : (
                    <ArrowUpAZ className="size-4" />
                  )}
                  <span className="hidden sm:inline">
                    {candidateSortDir === 'asc' ? 'A–Z' : 'Z–A'}
                  </span>
                </button>
              </div>

              {/* Dense candidate table — no avatars/initials */}
              <div className="overflow-hidden border border-border">
                <div
                  className={cn(
                    'max-h-[460px] overflow-y-auto transition-opacity duration-150',
                    isSearchPending ? 'opacity-70' : 'opacity-100',
                  )}
                >
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur">
                      <tr className="text-left">
                        <th className="ax-label px-3 py-2">Candidate</th>
                        <th className="ax-label px-3 py-2">Worker ID</th>
                        <th className="ax-label px-3 py-2 text-right">Rate</th>
                        <th className="ax-label px-3 py-2 text-right" aria-label="Select" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredWorkers.length === 0 ? (
                        <tr>
                          <td
                            colSpan={4}
                            className="px-3 py-6 text-center text-muted-foreground"
                          >
                            No candidates match “{debouncedCandidateSearch}”.
                          </td>
                        </tr>
                      ) : (
                        filteredWorkers.map((worker) => {
                          const isSelected = worker.worker_id === selectedWorkerId;
                          return (
                            <tr
                              key={worker.worker_id}
                              onClick={() => handleSelectCandidate(worker.worker_id)}
                              className={cn(
                                'cursor-pointer transition-colors',
                                isSelected ? 'bg-primary/5' : 'hover:bg-muted/40',
                              )}
                            >
                              <td className="relative max-w-[18rem] truncate px-3 py-2 font-medium text-foreground">
                                {isSelected && (
                                  <span
                                    aria-hidden
                                    className="absolute inset-y-0 left-0 w-1 bg-primary"
                                  />
                                )}
                                {worker.display_name}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-muted-foreground">
                                {worker.external_worker_id || '—'}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-foreground">
                                {formatMoney(worker.default_pay_rate)}
                                <span className="ml-1 text-[11px] text-muted-foreground">/hr</span>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-right">
                                {isSelected ? (
                                  <CheckCircle2 className="ml-auto size-4 text-primary" />
                                ) : (
                                  <span className="text-[11px] font-medium text-primary">
                                    Select
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </Card>
    );
  }

  function renderStep2() {
    return (
      <Card className="overflow-hidden p-0">
        <PanelHeader title="Billing period" meta={selectedWorker?.display_name} />
        <div className="space-y-3 p-3">
          <p className="text-sm text-muted-foreground">
            Choose a recent completed billing month. Months that already have an active invoice
            are hidden automatically.
          </p>

          {loadingPeriods ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading billing periods…
            </p>
          ) : availableBillingPeriods.length === 0 ? (
            <div className="border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
              No billable months are available for this candidate in the recent three-month window.
            </div>
          ) : (
            <div className="max-w-sm space-y-1.5">
              <label className="ax-label text-muted-foreground">Billing month</label>
              <Select
                value={selectedBillingPeriod ?? ''}
                onValueChange={(value) => setSelectedBillingPeriod(value || null)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select a billing month…" />
                </SelectTrigger>
                <SelectContent>
                  {availableRecentBillingPeriods.map((period) => (
                    <SelectItem key={period.billing_period_id} value={period.period_label}>
                      {formatBillingMonthLabel(period)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      </Card>
    );
  }

  function renderStep3() {
    return (
      <div className="space-y-3">
        <Card className="overflow-hidden p-0">
          <PanelHeader title="Invoice details" />
          <div className="grid gap-3 p-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="ax-label text-muted-foreground">Invoice number</label>
              <Input
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="Enter vendor invoice number"
              />
            </div>
            <div className="space-y-1.5">
              <label className="ax-label text-muted-foreground">Invoice date</label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className={cn(
                      'w-full justify-between font-normal',
                      !invoiceDate && 'text-muted-foreground'
                    )}
                  >
                    <span>{invoiceDate ? formatInvoiceDateLabel(invoiceDate) : 'Select invoice date'}</span>
                    <CalendarDays className="size-4 text-muted-foreground" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={selectedInvoiceDate}
                    onSelect={(value) => {
                      if (!value) return;
                      setInvoiceDate(formatDateInputValue(value));
                    }}
                    disabled={invoiceDateMaxDate ? { after: invoiceDateMaxDate } : undefined}
                    captionLayout="dropdown"
                    initialFocus
                  />
                </PopoverContent>
              </Popover>
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <label className="ax-label text-muted-foreground">
                Vendor note <span className="normal-case tracking-normal text-muted-foreground/70">(optional)</span>
              </label>
              <Textarea
                value={vendorNote}
                onChange={(e) => setVendorNote(e.target.value)}
                placeholder="Optional note for Axiom finance about this invoice."
                rows={3}
              />
            </div>
          </div>
        </Card>

        <Card className="overflow-hidden p-0">
          <PanelHeader
            title="Weekly billing lines"
            meta={
              selectedBillingPeriod
                ? `${formatBillingPeriodLabel(selectedBillingPeriod)} · ${billingWeeks.length} week${billingWeeks.length !== 1 ? 's' : ''}`
                : `${billingWeeks.length} week${billingWeeks.length !== 1 ? 's' : ''}`
            }
          />

          {loadingBillingWeeks ? (
            <p className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading scheduled weekly lines…
            </p>
          ) : billingWeeksError ? (
            <p className="px-3 py-3 text-sm text-destructive">{billingWeeksError}</p>
          ) : billingWeeks.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">
              This billing period does not have configured weekly lines yet.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-muted/40">
                <tr className="text-left">
                  <th className="ax-label px-3 py-2">Week</th>
                  <th className="ax-label px-3 py-2 w-[9rem]">Hours</th>
                  <th className="ax-label px-3 py-2 text-right">Rate</th>
                  <th className="ax-label px-3 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {billingWeeks.map((week) => {
                  const enteredHours = Number(hoursByLine[week.id] || 0);
                  const safeHours = Number.isNaN(enteredHours) ? 0 : enteredHours;
                  const weekRate = toCurrencyNumber(week.pay_rate);
                  const lineAmount = safeHours * weekRate;
                  return (
                    <tr key={week.id} className="hover:bg-muted/40">
                      <td className="whitespace-nowrap px-3 py-2 font-medium text-foreground">
                        {formatWorkspaceDate(week.week_start)} – {formatWorkspaceDate(week.week_end)}
                      </td>
                      <td className="px-3 py-2">
                        <Input
                          type="text"
                          inputMode="decimal"
                          placeholder="0"
                          value={hoursByLine[week.id] ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === '' || /^\d*\.?\d*$/.test(val)) {
                              setHoursByLine((current) => ({
                                ...current,
                                [week.id]: val,
                              }));
                            }
                          }}
                          className="h-8 w-24 text-right font-mono tabular-nums"
                          aria-label={`Hours for week starting ${week.week_start}`}
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                        {formatMoney(weekRate)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-foreground">
                        {formatMoney(lineAmount)}
                      </td>
                    </tr>
                  );
                })}
                <tr className="border-t-2 border-border bg-muted/30 font-medium">
                  <td className="px-3 py-2 text-foreground">Total</td>
                  <td className="px-3 py-2 font-mono tabular-nums text-foreground">{totalHours}</td>
                  <td className="px-3 py-2" />
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">
                    {formatMoney(total)}
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-hidden p-0">
          <PanelHeader
            title="Documents"
            meta={documents.length > 0 ? `${documents.length} attached` : 'at least one required'}
          />
          <UploadZone
            description="Upload your invoice PDF and any supporting documents such as timesheets. At least one document is required."
            documents={documents}
            selectedType={selectedDocumentType}
            onTypeChange={setSelectedDocumentType}
            onFilesAdded={(files) =>
              setDocuments((current) => addDocuments(current, files, selectedDocumentType))
            }
            onFileRemoved={(fileKey) =>
              setDocuments((current) =>
                current.filter(
                  (doc) => getDocumentFileKey(doc.file, doc.type) !== fileKey
                )
              )
            }
          />
        </Card>
      </div>
    );
  }

  function renderStep4() {
    const weekRows = billingWeeks
      .map((week) => {
        const hours = Number(hoursByLine[week.id] || 0);
        const safeHours = Number.isNaN(hours) ? 0 : hours;
        return { week, safeHours };
      })
      .filter(({ safeHours }) => safeHours > 0);

    const summaryCells: { label: string; value: string; step: number; mono?: boolean }[] = [
      { label: 'Candidate', value: selectedWorker?.display_name ?? '—', step: 1 },
      {
        label: 'Billing period',
        value: selectedBillingPeriod ? formatBillingPeriodLabel(selectedBillingPeriod) : '—',
        step: 2,
      },
      { label: 'Invoice #', value: invoiceNumber || '—', step: 3, mono: true },
      { label: 'Invoice date', value: formatInvoiceDateLabel(invoiceDate), step: 3, mono: true },
    ];

    return (
      <div className="space-y-3">
        {/* Submission lock notice — one-line */}
        <div className="flex items-start gap-2 border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p>
            <span className="font-semibold">Submission locks this invoice.</span> Once you confirm,
            it cannot be edited. If a correction is needed later, ask Axiom to reject it so you can
            resubmit.
          </p>
        </div>

        {/* Summary KPI strip */}
        <div className="flex flex-wrap items-stretch border border-border bg-card">
          {summaryCells.map((cell) => (
            <div
              key={cell.label}
              className="group flex min-w-0 flex-1 items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0"
            >
              <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                {cell.label}
              </span>
              <span
                className={cn(
                  'truncate text-sm font-bold text-foreground',
                  cell.mono && 'font-mono tabular-nums',
                )}
                title={cell.value}
              >
                {cell.value}
              </span>
              <button
                type="button"
                onClick={() => goToStep(cell.step)}
                className="ml-auto text-[10px] font-medium uppercase tracking-wide text-primary hover:underline"
              >
                Edit
              </button>
            </div>
          ))}
        </div>

        {/* Weekly hours — dense table */}
        <Card className="overflow-hidden p-0">
          <PanelHeader title="Weekly hours" meta={`${weekRows.length} line${weekRows.length !== 1 ? 's' : ''}`} />
          {weekRows.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">No hours entered.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-muted/40">
                <tr className="text-left">
                  <th className="ax-label px-3 py-2">Week</th>
                  <th className="ax-label px-3 py-2 text-right">Hours</th>
                  <th className="ax-label px-3 py-2 text-right">Rate</th>
                  <th className="ax-label px-3 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {weekRows.map(({ week, safeHours }) => {
                  const rate = toCurrencyNumber(week.pay_rate);
                  return (
                    <tr key={week.id} className="hover:bg-muted/40">
                      <td className="whitespace-nowrap px-3 py-2 text-foreground">
                        {formatWorkspaceDate(week.week_start)} – {formatWorkspaceDate(week.week_end)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-foreground">
                        {safeHours}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                        {formatMoney(rate)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-foreground">
                        {formatMoney(safeHours * rate)}
                      </td>
                    </tr>
                  );
                })}
                <tr className="border-t-2 border-border bg-muted/30 font-medium">
                  <td className="px-3 py-2 text-foreground">Total</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">
                    {totalHours}
                  </td>
                  <td className="px-3 py-2" />
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">
                    {formatMoney(total)}
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </Card>

        {/* Documents — dense rows */}
        <Card className="overflow-hidden p-0">
          <PanelHeader
            title="Documents"
            meta={`${documents.length} attached`}
          />
          {documents.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">No documents attached.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-muted/40">
                <tr className="text-left">
                  <th className="ax-label px-3 py-2">File</th>
                  <th className="ax-label px-3 py-2 text-right">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {documents.map(({ file, type }) => (
                  <tr key={getDocumentFileKey(file, type)} className="hover:bg-muted/40">
                    <td
                      className="max-w-[20rem] truncate px-3 py-2 text-foreground"
                      title={getDocumentFilePath(file)}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />
                        {getDocumentFilePath(file)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right text-muted-foreground">
                      {formatDocumentType(type)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        {vendorNote.trim() && (
          <Card className="overflow-hidden p-0">
            <PanelHeader title="Vendor note" />
            <p className="whitespace-pre-wrap px-3 py-2 text-sm text-foreground">{vendorNote}</p>
          </Card>
        )}
      </div>
    );
  }

  /* ------------------------------------------------------------------ */
  /*  Right-rail summary                                                */
  /* ------------------------------------------------------------------ */

  function renderSummary() {
    const missing: string[] = [];
    if (!step1Complete) missing.push('candidate');
    if (!step2Complete) missing.push('billing period');
    if (!invoiceDate) missing.push('invoice date');
    if (!invoiceNumber.trim()) missing.push('invoice number');
    if (!hasHours) missing.push('weekly hours');
    if (!hasDocuments) missing.push('documents');

    const fields: { label: string; node: React.ReactNode }[] = [
      {
        label: 'Candidate',
        node: selectedWorker?.display_name ?? (
          <span className="text-muted-foreground">Not selected</span>
        ),
      },
      {
        label: 'Billing period',
        node: selectedBillingPeriod ? (
          formatBillingPeriodLabel(selectedBillingPeriod)
        ) : (
          <span className="text-muted-foreground">Not selected</span>
        ),
      },
      {
        label: 'Invoice #',
        node: invoiceNumber.trim() ? (
          <span className="font-mono">{invoiceNumber.trim()}</span>
        ) : (
          <span className="text-muted-foreground">Not entered</span>
        ),
      },
      {
        label: 'Invoice date',
        node: invoiceDate ? (
          <span className="font-mono">{formatInvoiceDateLabel(invoiceDate)}</span>
        ) : (
          <span className="text-muted-foreground">Not selected</span>
        ),
      },
      {
        label: 'Documents',
        node:
          documents.length > 0 ? (
            `${documents.length} attached`
          ) : (
            <span className="text-muted-foreground">None</span>
          ),
      },
    ];

    return (
      <Card className="overflow-hidden p-0 lg:sticky lg:top-3">
        <PanelHeader title="Summary" />

        {/* Total + hours KPI strip — numbers never get their own panel */}
        <div className="flex border-b border-border">
          <div className="flex flex-1 items-baseline gap-2 border-r border-border px-3 py-2">
            <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Total
            </span>
            <span className="text-sm font-bold tabular-nums text-foreground">
              {formatMoney(total)}
            </span>
          </div>
          <div className="flex flex-1 items-baseline gap-2 px-3 py-2">
            <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Hours
            </span>
            <span className="text-sm font-bold tabular-nums text-foreground">{totalHours}</span>
          </div>
        </div>

        {/* Field readout — dense divided rows */}
        <dl className="divide-y divide-border text-sm">
          {fields.map((field) => (
            <div
              key={field.label}
              className="flex items-baseline justify-between gap-3 px-3 py-2"
            >
              <dt className="ax-label shrink-0 text-muted-foreground">{field.label}</dt>
              <dd className="truncate text-right font-medium text-foreground">{field.node}</dd>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-3 px-3 py-2">
            <dt className="ax-label shrink-0 text-muted-foreground">Compliance</dt>
            <dd className="text-right">
              {isLoadingCompliance ? (
                <span className="font-medium text-muted-foreground">Checking…</span>
              ) : complianceCanSubmitInvoice ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="size-4" />
                  Approved
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-medium text-destructive">
                  <AlertTriangle className="size-4" />
                  Blocked
                </span>
              )}
            </dd>
          </div>
        </dl>

        {!isLoadingCompliance && !complianceCanSubmitInvoice && (
          <p className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
            {complianceEligibilityError ||
              `${complianceBlockerCount} required document${complianceBlockerCount === 1 ? '' : 's'} need approval.`}
          </p>
        )}

        {missing.length > 0 && wizardStep === WIZARD_STEPS.length && (
          <p className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
            Still needed: {missing.join(', ')}
          </p>
        )}
      </Card>
    );
  }

  /* ------------------------------------------------------------------ */
  /*  Main render                                                       */
  /* ------------------------------------------------------------------ */

  const isLastStep = wizardStep === WIZARD_STEPS.length;
  const canProceed = canAdvanceFrom(wizardStep);
  const allRequiredDone = step1Complete && step2Complete && step3Complete;

  return (
    <div className="relative space-y-3">
      {/* Submission Overlay */}
      {(isValidating || isSubmitting) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/40 backdrop-blur-[2px] animate-in fade-in duration-300">
          <div className="flex items-center gap-3 border border-border bg-background px-6 py-4 shadow-xl animate-in fade-in zoom-in-95 duration-300">
            <Loader2 className="size-5 animate-spin text-primary" />
            <p className="text-sm font-medium text-foreground">Submitting invoice…</p>
          </div>
        </div>
      )}

      {/* Error Dialog */}
      <Dialog open={errorDialog !== null} onOpenChange={(open) => { if (!open) setErrorDialog(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center border border-destructive/30 bg-destructive/10">
                <AlertTriangle className="size-5 text-destructive" />
              </div>
              <DialogTitle>{errorDialog?.title}</DialogTitle>
            </div>
            <DialogDescription className="pt-1">{errorDialog?.message}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 sm:flex-row">
            {errorDialog?.existingInvoiceId && (
              <Button
                variant="outline"
                onClick={() => {
                  setErrorDialog(null);
                  router.push(`/vendor/invoice-status/${encodeURIComponent(errorDialog.existingInvoiceId!)}`);
                }}
              >
                View existing invoice
              </Button>
            )}
            <Button onClick={() => setErrorDialog(null)}>Got it</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Compliance Gate Dialog */}
      <Dialog open={isComplianceDialogOpen} onOpenChange={setIsComplianceDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center border border-destructive/30 bg-destructive/10">
                <AlertTriangle className="size-5 text-destructive" />
              </div>
              <DialogTitle>Compliance approval required</DialogTitle>
            </div>
            <DialogDescription className="pt-1">
              Invoice submission is blocked until all required compliance documents are approved by Axiom.
            </DialogDescription>
          </DialogHeader>
          {complianceEligibilityError ? (
            <div className="border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {complianceEligibilityError}
            </div>
          ) : complianceEligibility?.blockers.length ? (
            <div className="border border-border bg-muted/30 p-3">
              <p className="ax-label text-foreground">Required documents needing action</p>
              <div className="mt-3 space-y-2">
                {complianceEligibility.blockers.slice(0, 5).map((blocker) => (
                  <div key={blocker.document_id} className="flex items-start justify-between gap-3 text-sm">
                    <div>
                      <p className="font-medium text-foreground">{blocker.label}</p>
                      <p className="text-xs text-muted-foreground">{blocker.reason}</p>
                    </div>
                    <span className="inline-flex shrink-0 items-center border border-border bg-background px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      {blocker.status.replaceAll('_', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          <DialogFooter className="flex-col gap-2 sm:flex-row">
            <Button variant="outline" onClick={() => setIsComplianceDialogOpen(false)}>
              Back to invoice
            </Button>
            <Button
              onClick={() => {
                setIsComplianceDialogOpen(false);
                router.push('/vendor/compliance-documents');
              }}
            >
              Go to Compliance Documents
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Submit Confirmation Dialog */}
      <Dialog open={isSubmitConfirmOpen} onOpenChange={setIsSubmitConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center border border-amber-300 bg-amber-100 dark:border-amber-900/60 dark:bg-amber-900/40">
                <AlertTriangle className="size-5 text-amber-700 dark:text-amber-300" />
              </div>
              <DialogTitle>Confirm Invoice Submission</DialogTitle>
            </div>
            <DialogDescription className="pt-1">
              Please review your invoice details carefully before submitting. Once you click
              Confirm Submit, this invoice cannot be edited.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 sm:flex-row">
            <Button
              variant="outline"
              onClick={() => setIsSubmitConfirmOpen(false)}
              disabled={isSubmitting || isValidating}
            >
              Back to Review
            </Button>
            <Button
              onClick={async () => {
                await handleSubmitInvoice();
                setIsSubmitConfirmOpen(false);
              }}
              disabled={isSubmitting || isValidating}
            >
              {isValidating || isSubmitting ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  Submitting…
                </>
              ) : (
                'Confirm Submit'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Wizard progress */}
      <WizardStepper
        currentStep={wizardStep}
        furthestStep={furthestStep}
        onStepClick={goToStep}
      />

      <div className="grid items-start gap-3 xl:grid-cols-[1.4fr_0.6fr]">
        {/* Main wizard panel */}
        <div className="space-y-3">
          {wizardStep === 1 && renderStep1()}
          {wizardStep === 2 && renderStep2()}
          {wizardStep === 3 && renderStep3()}
          {wizardStep === 4 && renderStep4()}

          {/* Navigation */}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Button
              variant="outline"
              size="sm"
              onClick={goBack}
              disabled={wizardStep === 1 || isSubmitting || isValidating}
            >
              <ArrowLeft className="mr-2 size-4" />
              Back
            </Button>

            {isLastStep ? (
              <Button
                size="sm"
                onClick={() => void handleOpenSubmitConfirm()}
                disabled={isSubmitting || isValidating || isLoadingCompliance || !allRequiredDone}
              >
                {isValidating || isSubmitting ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    Submitting…
                  </>
                ) : complianceBlocksInvoice || complianceEligibilityError ? (
                  <>
                    <AlertTriangle className="mr-2 size-4" />
                    Resolve compliance
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="mr-2 size-4" />
                    Submit invoice
                  </>
                )}
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={
                  wizardStep === 1 && !isLoadingCompliance && !complianceCanSubmitInvoice
                    ? () => router.push('/vendor/compliance-documents')
                    : goNext
                }
                disabled={
                  isLoadingCompliance ||
                  (wizardStep === 1 && !complianceCanSubmitInvoice
                    ? false
                    : !canProceed)
                }
              >
                {wizardStep === 1 && !isLoadingCompliance && !complianceCanSubmitInvoice ? (
                  <>
                    <AlertTriangle className="mr-2 size-4" />
                    Resolve compliance
                  </>
                ) : (
                  <>
                    Continue
                    <ArrowRight className="ml-2 size-4" />
                  </>
                )}
              </Button>
            )}
          </div>
        </div>

        {/* Right summary rail */}
        {renderSummary()}
      </div>
    </div>
  );
}
