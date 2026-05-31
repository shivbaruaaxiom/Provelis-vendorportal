'use client';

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
  ChevronDown,
  Inbox,
  Loader2,
  Paperclip,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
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

function getInitials(displayName: string) {
  const parts = displayName
    .replace(/,/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const AVATAR_PALETTE = [
  'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-200',
  'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-200',
  'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200',
  'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-200',
  'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-200',
  'bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-200',
  'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-900/40 dark:text-fuchsia-200',
];

function getAvatarColor(key: string) {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

/* ------------------------------------------------------------------ */
/*  Document Type Select                                              */
/* ------------------------------------------------------------------ */

function DocumentTypeSelect({
  value,
  onChange,
}: {
  value: DocumentType;
  onChange: (value: DocumentType) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const selected = DOCUMENT_TYPE_OPTIONS.find((o) => o.value === value);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 text-sm text-foreground hover:bg-muted/30"
      >
        <span>{selected?.label ?? value}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </button>

      {open && (
        <div className="absolute bottom-full left-0 z-50 mb-1 w-full overflow-hidden rounded-md border border-border bg-background shadow-lg">
          {DOCUMENT_TYPE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`w-full px-3 py-2 text-left text-sm transition-colors hover:bg-muted ${option.value === value ? 'bg-muted font-medium text-foreground' : 'text-foreground'
                }`}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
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
  const inputId = `vendor-invoice-upload-${selectedType.toLowerCase()}`;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  function handleFilesAdded(files: FileList) {
    const selectedFiles = Array.from(files);
    if (selectedFiles.length > 0) {
      onFilesAdded(selectedFiles);
    }
  }

  return (
    <div
      className={`rounded-2xl border border-dashed p-5 transition-colors ${isDragging ? 'border-primary bg-primary/5' : 'border-border bg-muted/20'
        }`}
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
      <input
        ref={fileInputRef}
        id={inputId}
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

      <div className="flex items-start gap-3">
        <div className="inline-flex size-11 items-center justify-center rounded-2xl bg-background text-primary">
          <Upload className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-medium text-foreground">Document upload</p>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>

          <div className="mt-4 max-w-xs space-y-2">
            <label className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
              Document type
            </label>
            <DocumentTypeSelect value={selectedType} onChange={onTypeChange} />
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
            >
              <Inbox className="mr-1.5 size-4" />
              Drag and drop or browse
            </Button>
          </div>

          {documents.length > 0 && (
            <div className="mt-4 space-y-2">
              {documents.map(({ file, type }) => (
                <div
                  key={getDocumentFileKey(file, type)}
                  className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-medium text-foreground">
                        {getDocumentFilePath(file)}
                      </p>
                      <Badge variant="secondary">{formatDocumentType(type)}</Badge>
                    </div>
                    <p className="text-muted-foreground">
                      {(file.size / 1024 / 1024).toFixed(2)} MB
                    </p>
                  </div>
                  <div className="ml-3 flex items-center gap-2">
                    <Paperclip className="size-4 shrink-0 text-muted-foreground" />
                    <button
                      type="button"
                      className="rounded-full p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      onClick={() =>
                        onFileRemoved(getDocumentFileKey(file, type))
                      }
                      aria-label={`Remove ${file.name}`}
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Wizard Stepper                                                    */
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
    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
      {WIZARD_STEPS.map((step, index) => {
        const isActive = step.id === currentStep;
        const isCompleted = step.id < currentStep;
        const isReachable = step.id <= furthestStep;
        return (
          <div key={step.id} className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              disabled={!isReachable}
              onClick={() => isReachable && onStepClick(step.id)}
              className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${isActive
                  ? 'bg-primary text-primary-foreground'
                  : isCompleted
                    ? 'bg-green-100 text-green-700 hover:bg-green-200 dark:bg-green-900/60 dark:text-green-300'
                    : isReachable
                      ? 'bg-muted text-foreground hover:bg-muted/70'
                      : 'bg-muted/50 text-muted-foreground cursor-not-allowed'
                }`}
            >
              <span
                className={`flex size-5 items-center justify-center rounded-full text-xs ${isActive
                    ? 'bg-primary-foreground/20'
                    : isCompleted
                      ? 'bg-green-200 dark:bg-green-800'
                      : 'bg-background'
                  }`}
              >
                {isCompleted ? <CheckCircle2 className="size-3.5" /> : step.id}
              </span>
              <span className="hidden sm:inline">{step.label}</span>
            </button>
            {index < WIZARD_STEPS.length - 1 && (
              <div className="hidden h-px w-6 bg-border sm:block" />
            )}
          </div>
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

      const response = await fetch('/api/vendor/invoices', {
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

    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center">
        <div className="w-full max-w-lg space-y-6">
          <div className="flex flex-col items-center gap-4 text-center">
            <div className={`flex size-16 items-center justify-center rounded-full ${submissionResult.processingStatus === 'EXCEPTION'
                ? 'bg-amber-100 dark:bg-amber-900/40'
                : 'bg-green-100 dark:bg-green-900/40'
              }`}>
              {submissionResult.processingStatus === 'EXCEPTION' ? (
                <AlertTriangle className="size-8 text-amber-600 dark:text-amber-400" />
              ) : (
                <CheckCircle2 className="size-8 text-green-600 dark:text-green-400" />
              )}
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-foreground">Invoice submitted</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {submissionResult.processingStatus === 'EXCEPTION'
                  ? 'Your invoice has been submitted and is moving through the approval process. Axiom will review it and raise a portal ticket if correction is required.'
                  : 'Your invoice has been submitted and is moving through the approval process.'}
              </p>
            </div>
          </div>

          <Card className="divide-y divide-border overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
                  Invoice number
                </p>
                <p className="mt-0.5 text-lg font-semibold text-foreground">
                  {submissionResult.invoiceNumber}
                </p>
              </div>
              <Badge className={
                submissionResult.processingStatus === 'QB_CREATED'
                  ? 'border-green-200 bg-green-100 text-green-700 dark:border-green-800 dark:bg-green-900/40 dark:text-green-300'
                  : submissionResult.processingStatus === 'EXCEPTION'
                    ? 'border-amber-200 bg-amber-100 text-amber-700 dark:border-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                    : 'border-blue-200 bg-blue-100 text-blue-700 dark:border-blue-800 dark:bg-blue-900/40 dark:text-blue-300'
              }>
                {submissionResult.processingStatus === 'QB_CREATED'
                  ? 'Approved'
                  : submissionResult.processingStatus === 'EXCEPTION'
                    ? 'Needs Review'
                    : submissionResult.processingStatus === 'VALIDATED'
                      ? 'Pending Approval'
                      : 'Submitted'}
              </Badge>
            </div>

            <div className="grid grid-cols-2 divide-x divide-border">
              <div className="px-5 py-4">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Candidate</p>
                <p className="mt-0.5 font-medium text-foreground">{submissionResult.candidateName}</p>
              </div>
              <div className="px-5 py-4">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Billing period</p>
                <p className="mt-0.5 font-medium text-foreground">
                  {formatBillingPeriodLabel(submissionResult.billingPeriod)}
                </p>
              </div>
            </div>

            <div className="px-5 py-4">
              <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Invoice total</p>
              <p className="mt-0.5 text-2xl font-semibold text-foreground">
                {formatMoney(submissionResult.total)}
              </p>
            </div>

            <div className="bg-muted/30 px-5 py-3">
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">What happens next:</span>{' '}
                {submissionResult.processingStatus === 'QB_CREATED'
                  ? 'Your invoice has been submitted and is moving through the approval process according to your vendor terms.'
                  : submissionResult.processingStatus === 'EXCEPTION'
                    ? 'Your invoice has been submitted and is moving through the approval process. Axiom will review it and create a portal ticket if a correction is needed.'
                    : 'Your invoice has been submitted and is moving through the approval process. You can track its status on the invoice status page.'}
              </p>
            </div>
          </Card>

          <div className="flex flex-col gap-3">
            <Button
              className="w-full"
              onClick={() => {
                router.push(detailHref);
                router.refresh();
              }}
            >
              <ArrowRight className="mr-2 size-4" />
              View invoice
            </Button>
            <Button variant="outline" className="w-full" onClick={handleCreateAnother}>
              <Plus className="mr-2 size-4" />
              Create another invoice
            </Button>
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------------ */
  /*  Step renderers                                                    */
  /* ------------------------------------------------------------------ */

  function renderStep1() {
    return (
      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-base font-semibold text-foreground">Who are you invoicing for?</h2>
          <p className="text-sm text-muted-foreground">
            Select the candidate you are creating this invoice for.
          </p>
        </div>

        {isLoadingCompliance ? (
          <div className="mt-5 flex items-start gap-3 rounded-xl border border-border bg-muted/20 p-4">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10">
              <Loader2 className="size-4 animate-spin text-primary" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">Checking compliance status</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Candidate selection is available while we verify your compliance document approvals.
              </p>
            </div>
          </div>
        ) : !complianceCanSubmitInvoice ? (
          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 size-5 shrink-0" />
                <div>
                  <p className="text-sm font-semibold">Compliance approval required</p>
                  <p className="mt-1 text-sm">
                    You can review and select a candidate, but you cannot continue to invoice details until Axiom
                    approves all required compliance documents.
                  </p>
                  <p className="mt-2 text-xs">
                    {complianceEligibilityError ||
                      `${complianceBlockerCount} required document${complianceBlockerCount === 1 ? '' : 's'} need approval.`}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button
                  variant="outline"
                  className="border-amber-300 bg-background/80"
                  onClick={() => void refreshComplianceEligibility()}
                >
                  Recheck
                </Button>
                <Button onClick={() => router.push('/vendor/compliance-documents')}>
                  Go to Compliance Documents
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
            <CheckCircle2 className="size-4" />
            Compliance approved. You can continue after selecting a candidate.
          </div>
        )}

        {workerLoadError && <div className="mt-4 text-sm text-destructive">{workerLoadError}</div>}

        {isLoadingWorkers && (
          <div className="mt-5 flex items-center gap-2 rounded-xl border border-border bg-muted/20 p-4 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading candidates...
          </div>
        )}

        {!isLoadingWorkers && !workerLoadError && sourceWorkers.length === 0 && (
          <div className="mt-5 rounded-xl border border-border bg-muted/20 p-4 text-sm text-muted-foreground">
            No candidates are currently available for invoicing.
          </div>
        )}

        {!isLoadingWorkers && sourceWorkers.length > 0 && (
          <div className="mt-5 overflow-hidden rounded-xl border border-border bg-background">
            <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-background/95 p-2 backdrop-blur">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={candidateSearch}
                  onChange={(e) => setCandidateSearch(e.target.value)}
                  placeholder="Search by name or worker ID"
                  className="border-0 bg-transparent pl-9 pr-9 shadow-none focus-visible:ring-0"
                />
                {candidateSearch && (
                  <button
                    type="button"
                    onClick={() => setCandidateSearch('')}
                    className="absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    aria-label="Clear search"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  setCandidateSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                }
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label={`Sort by name ${candidateSortDir === 'asc' ? 'ascending' : 'descending'}`}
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

            <div
              className={`h-[520px] overflow-y-auto transition-opacity duration-150 ${isSearchPending ? 'opacity-70' : 'opacity-100'
                }`}
            >
              {filteredWorkers.length === 0 ? (
                <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
                  No candidates match &ldquo;{debouncedCandidateSearch}&rdquo;.
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {filteredWorkers.map((worker) => {
                    const isSelected = worker.worker_id === selectedWorkerId;
                    const initials = getInitials(worker.display_name);
                    const avatarColor = getAvatarColor(worker.worker_id);
                    return (
                      <li key={worker.worker_id} className="relative">
                        {isSelected && (
                          <span
                            aria-hidden
                            className="absolute inset-y-0 left-0 w-1 bg-primary"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => handleSelectCandidate(worker.worker_id)}
                          className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${isSelected ? 'bg-primary/5' : 'hover:bg-muted/40'
                            }`}
                        >
                          <span
                            className={`flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${avatarColor}`}
                            aria-hidden
                          >
                            {initials}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-3">
                              <p className="truncate text-sm font-medium text-foreground">
                                {worker.display_name}
                              </p>
                              <p className="shrink-0 text-xs text-muted-foreground">
                                {formatMoney(worker.default_pay_rate)}/hr
                              </p>
                            </div>
                            {worker.external_worker_id && (
                              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                {worker.external_worker_id}
                              </p>
                            )}
                          </div>
                          {isSelected && (
                            <CheckCircle2 className="size-4 shrink-0 text-primary" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}
      </Card>
    );
  }

  function renderStep2() {
    return (
      <Card className="p-6">
        <h2 className="text-lg font-semibold text-foreground">Select billing period</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose one of the recent completed billing months for{' '}
          <span className="font-medium text-foreground">{selectedWorker?.display_name}</span>.
          Months that already have an active invoice are hidden automatically.
        </p>

        {loadingPeriods ? (
          <div className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading billing periods...
          </div>
        ) : availableBillingPeriods.length === 0 ? (
          <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
            No billable months are available for this candidate in the recent three-month window.
          </div>
        ) : (
          <div className="mt-5 max-w-xl space-y-2">
            <label className="text-sm font-medium text-foreground">Billing month</label>
            <Select
              value={selectedBillingPeriod ?? ''}
              onValueChange={(value) => setSelectedBillingPeriod(value || null)}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select a billing month..." />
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
      </Card>
    );
  }

  function renderStep3() {
    return (
      <div className="space-y-6">
        <Card className="p-6">
          <h2 className="text-lg font-semibold text-foreground">Invoice details</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Enter your invoice number, invoice date, and any notes for Axiom finance.
          </p>

          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">Invoice number</label>
              <Input
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="Enter vendor invoice number"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">Invoice date</label>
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
            <div className="space-y-2 md:col-span-2">
              <label className="text-sm font-medium text-foreground">
                Vendor note <span className="font-normal text-muted-foreground">(optional)</span>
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

        <Card className="p-6">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-foreground">Weekly billing lines</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Enter the hours worked for each week in{' '}
                {selectedBillingPeriod ? formatBillingPeriodLabel(selectedBillingPeriod) : ''}.
              </p>
            </div>
            <Badge variant="outline">
              {billingWeeks.length} week{billingWeeks.length !== 1 ? 's' : ''}
            </Badge>
          </div>

          <div className="mt-5 space-y-3">
            {loadingBillingWeeks && (
              <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                Loading scheduled weekly lines...
              </div>
            )}

            {billingWeeksError && !loadingBillingWeeks && (
              <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
                {billingWeeksError}
              </div>
            )}

            <div className="space-y-2">
              {!loadingBillingWeeks &&
                !billingWeeksError &&
                billingWeeks.map((week) => {
                  const enteredHours = Number(hoursByLine[week.id] || 0);
                  const safeHours = Number.isNaN(enteredHours) ? 0 : enteredHours;
                  const weekRate = toCurrencyNumber(week.pay_rate);
                  const lineAmount = safeHours * weekRate;

                  return (
                    <div key={week.id} className="rounded-xl border border-border bg-background p-3">
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <p className="text-sm font-medium text-foreground">
                          {formatWorkspaceDate(week.week_start)} &mdash;{' '}
                          {formatWorkspaceDate(week.week_end)}
                        </p>

                        <div className="grid grid-cols-3 gap-3 lg:min-w-[340px]">
                          <div className="space-y-1">
                            <label className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                              Hours
                            </label>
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
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                              Rate
                            </label>
                            <div className="rounded-md border border-input bg-muted/30 px-3 py-2 text-sm text-foreground">
                              {formatMoney(weekRate)}
                            </div>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                              Amount
                            </label>
                            <div className="rounded-md border border-input bg-background px-3 py-2 text-sm font-medium text-foreground">
                              {formatMoney(lineAmount)}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              {!loadingBillingWeeks && !billingWeeksError && billingWeeks.length === 0 && (
                <div className="rounded-xl border border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
                  This billing period does not have configured weekly lines yet.
                </div>
              )}
            </div>
          </div>
        </Card>

        <Card className="p-6">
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

    return (
      <div className="space-y-6">
        <Card className="p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-foreground">Review & submit</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Double-check everything before sending to Axiom finance.
              </p>
            </div>
            <Badge className="border-green-200 bg-green-100 text-green-700 dark:border-green-800 dark:bg-green-900/40 dark:text-green-300">
              Ready to submit
            </Badge>
          </div>
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <p className="font-medium text-foreground">Submission locks this invoice.</p>
            <p className="mt-1 text-muted-foreground">
              Please review your invoice details carefully before submitting. Once you click
              Confirm Submit, this invoice cannot be edited. If a correction is needed later,
              ask Axiom to reject it so you can update and resubmit it.
            </p>
          </div>
        </Card>

        <Card className="divide-y divide-border overflow-hidden">
          <div className="grid grid-cols-1 divide-y divide-border md:grid-cols-2 md:divide-x md:divide-y-0 xl:grid-cols-4">
            <div className="px-5 py-4">
              <div className="flex items-center justify-between">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Candidate</p>
                <button
                  type="button"
                  onClick={() => goToStep(1)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Edit
                </button>
              </div>
              <p className="mt-1 font-medium text-foreground">{selectedWorker?.display_name}</p>
              {selectedWorker?.external_worker_id && (
                <p className="text-xs text-muted-foreground">
                  Worker ID: {selectedWorker.external_worker_id}
                </p>
              )}
            </div>
            <div className="px-5 py-4">
              <div className="flex items-center justify-between">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Billing period</p>
                <button
                  type="button"
                  onClick={() => goToStep(2)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Edit
                </button>
              </div>
              <p className="mt-1 font-medium text-foreground">
                {selectedBillingPeriod ? formatBillingPeriodLabel(selectedBillingPeriod) : '—'}
              </p>
            </div>
            <div className="px-5 py-4">
              <div className="flex items-center justify-between">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Invoice date</p>
                <button
                  type="button"
                  onClick={() => goToStep(3)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Edit
                </button>
              </div>
              <p className="mt-1 font-medium text-foreground">{formatInvoiceDateLabel(invoiceDate)}</p>
            </div>
            <div className="px-5 py-4">
              <div className="flex items-center justify-between">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Invoice number</p>
                <button
                  type="button"
                  onClick={() => goToStep(3)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Edit
                </button>
              </div>
              <p className="mt-1 font-medium text-foreground">{invoiceNumber || '—'}</p>
            </div>
          </div>

          <div className="px-5 py-4">
            <div className="flex items-center justify-between">
              <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Weekly hours</p>
              <button
                type="button"
                onClick={() => goToStep(3)}
                className="text-xs font-medium text-primary hover:underline"
              >
                Edit
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {weekRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">No hours entered.</p>
              ) : (
                weekRows.map(({ week, safeHours }) => {
                  const rate = toCurrencyNumber(week.pay_rate);
                  return (
                    <div
                      key={week.id}
                      className="flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2 text-sm"
                    >
                      <span className="text-foreground">
                        {formatWorkspaceDate(week.week_start)} &mdash;{' '}
                        {formatWorkspaceDate(week.week_end)}
                      </span>
                      <span className="flex items-center gap-4 text-muted-foreground">
                        <span>
                          {safeHours} hrs &times; {formatMoney(rate)}
                        </span>
                        <span className="font-medium text-foreground">
                          {formatMoney(safeHours * rate)}
                        </span>
                      </span>
                    </div>
                  );
                })
              )}
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-sm">
              <span className="text-muted-foreground">Total hours: {totalHours}</span>
              <span className="text-lg font-semibold text-foreground">{formatMoney(total)}</span>
            </div>
          </div>

          <div className="px-5 py-4">
            <div className="flex items-center justify-between">
              <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Documents</p>
              <button
                type="button"
                onClick={() => goToStep(3)}
                className="text-xs font-medium text-primary hover:underline"
              >
                Edit
              </button>
            </div>
            {documents.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No documents attached.</p>
            ) : (
              <div className="mt-2 space-y-1.5">
                {documents.map(({ file, type }) => (
                  <div
                    key={getDocumentFileKey(file, type)}
                    className="flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate text-foreground">{getDocumentFilePath(file)}</span>
                    </div>
                    <Badge variant="secondary">{formatDocumentType(type)}</Badge>
                  </div>
                ))}
              </div>
            )}
          </div>

          {vendorNote.trim() && (
            <div className="px-5 py-4">
              <div className="flex items-center justify-between">
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Vendor note</p>
                <button
                  type="button"
                  onClick={() => goToStep(3)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Edit
                </button>
              </div>
              <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{vendorNote}</p>
            </div>
          )}
        </Card>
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

    return (
      <div className="space-y-6 lg:sticky lg:top-6">
        <Card className="p-6">
          <p className="text-sm text-muted-foreground">Invoice total</p>
          <p className="mt-2 text-3xl font-semibold text-foreground">{formatMoney(total)}</p>
          {totalHours > 0 && (
            <p className="mt-1 text-xs text-muted-foreground">{totalHours} hours across {billingWeeks.filter((w) => Number(hoursByLine[w.id] || 0) > 0).length} week(s)</p>
          )}

          <div className="mt-5 space-y-3 border-t border-border pt-4 text-sm">
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Candidate</p>
              <p className="mt-0.5 font-medium text-foreground">
                {selectedWorker?.display_name ?? <span className="text-muted-foreground">Not selected</span>}
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Billing period</p>
              <p className="mt-0.5 font-medium text-foreground">
                {selectedBillingPeriod ? (
                  formatBillingPeriodLabel(selectedBillingPeriod)
                ) : (
                  <span className="text-muted-foreground">Not selected</span>
                )}
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Invoice number</p>
              <p className="mt-0.5 font-medium text-foreground">
                {invoiceNumber.trim() || <span className="text-muted-foreground">Not entered</span>}
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Invoice date</p>
              <p className="mt-0.5 font-medium text-foreground">
                {invoiceDate ? (
                  formatInvoiceDateLabel(invoiceDate)
                ) : (
                  <span className="text-muted-foreground">Not selected</span>
                )}
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Documents</p>
              <p className="mt-0.5 font-medium text-foreground">
                {documents.length > 0 ? `${documents.length} attached` : (
                  <span className="text-muted-foreground">None</span>
                )}
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Compliance</p>
              {isLoadingCompliance ? (
                <p className="mt-0.5 font-medium text-muted-foreground">Checking...</p>
              ) : complianceCanSubmitInvoice ? (
                <p className="mt-0.5 inline-flex items-center gap-1.5 font-medium text-emerald-600">
                  <CheckCircle2 className="size-4" />
                  Approved
                </p>
              ) : (
                <div className="mt-1 space-y-2">
                  <p className="inline-flex items-center gap-1.5 font-medium text-destructive">
                    <AlertTriangle className="size-4" />
                    Blocked
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {complianceEligibilityError ||
                      `${complianceBlockerCount} required document${complianceBlockerCount === 1 ? '' : 's'} need approval.`}
                  </p>
                </div>
              )}
            </div>
          </div>

          {missing.length > 0 && wizardStep === WIZARD_STEPS.length && (
            <p className="mt-4 text-xs text-muted-foreground">
              Still needed: {missing.join(', ')}
            </p>
          )}
        </Card>
      </div>
    );
  }

  /* ------------------------------------------------------------------ */
  /*  Main render                                                       */
  /* ------------------------------------------------------------------ */

  const isLastStep = wizardStep === WIZARD_STEPS.length;
  const canProceed = canAdvanceFrom(wizardStep);
  const allRequiredDone = step1Complete && step2Complete && step3Complete;

  return (
    <div className="relative space-y-6">
      {/* Submission Overlay */}
      {(isValidating || isSubmitting) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/40 backdrop-blur-[2px] animate-in fade-in duration-300">
          <div className="flex flex-col items-center gap-5 rounded-2xl border border-border/60 bg-background/95 px-10 py-8 shadow-xl animate-in fade-in zoom-in-95 duration-300">
            <div className="relative flex size-12 items-center justify-center">
              <span className="absolute inline-flex size-full rounded-full bg-primary/20 animate-ping" />
              <span className="absolute inline-flex size-8 rounded-full bg-primary/30" />
              <span className="relative inline-flex size-3 rounded-full bg-primary" />
            </div>
            <div className="flex flex-col items-center gap-1.5">
              <p className="text-sm font-medium tracking-wide text-foreground">
                Submitting invoice
              </p>
              <div className="flex items-center gap-1" aria-hidden>
                <span className="size-1.5 rounded-full bg-muted-foreground/60 animate-pulse [animation-delay:-0.3s]" />
                <span className="size-1.5 rounded-full bg-muted-foreground/60 animate-pulse [animation-delay:-0.15s]" />
                <span className="size-1.5 rounded-full bg-muted-foreground/60 animate-pulse" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Error Dialog */}
      <Dialog open={errorDialog !== null} onOpenChange={(open) => { if (!open) setErrorDialog(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-destructive/10">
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
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-destructive/10">
                <AlertTriangle className="size-5 text-destructive" />
              </div>
              <DialogTitle>Compliance approval required</DialogTitle>
            </div>
            <DialogDescription className="pt-1">
              Invoice submission is blocked until all required compliance documents are approved by Axiom.
            </DialogDescription>
          </DialogHeader>
          {complianceEligibilityError ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {complianceEligibilityError}
            </div>
          ) : complianceEligibility?.blockers.length ? (
            <div className="rounded-lg border bg-muted/30 p-3">
              <p className="text-sm font-medium text-foreground">Required documents needing action</p>
              <div className="mt-3 space-y-2">
                {complianceEligibility.blockers.slice(0, 5).map((blocker) => (
                  <div key={blocker.document_id} className="flex items-start justify-between gap-3 text-sm">
                    <div>
                      <p className="font-medium text-foreground">{blocker.label}</p>
                      <p className="text-xs text-muted-foreground">{blocker.reason}</p>
                    </div>
                    <Badge variant="outline">{blocker.status.replaceAll('_', ' ')}</Badge>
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
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-900/40">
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
                  Submitting...
                </>
              ) : (
                'Confirm Submit'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Header */}
      <section>
        <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">Vendor Submission</p>
        <h1 className="mt-2 text-3xl font-semibold text-foreground">Create invoice</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Follow the steps below to submit your invoice to Axiom.
        </p>
      </section>

      {/* Wizard progress */}
      <WizardStepper
        currentStep={wizardStep}
        furthestStep={furthestStep}
        onStepClick={goToStep}
      />

      <div className="grid gap-6 xl:grid-cols-[1.35fr_0.65fr]">
        {/* Main wizard panel */}
        <div className="space-y-6">
          {wizardStep === 1 && renderStep1()}
          {wizardStep === 2 && renderStep2()}
          {wizardStep === 3 && renderStep3()}
          {wizardStep === 4 && renderStep4()}

          {/* Navigation */}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Button
              variant="outline"
              onClick={goBack}
              disabled={wizardStep === 1 || isSubmitting || isValidating}
            >
              <ArrowLeft className="mr-2 size-4" />
              Back
            </Button>

            {isLastStep ? (
              <Button
                onClick={() => void handleOpenSubmitConfirm()}
                disabled={isSubmitting || isValidating || isLoadingCompliance || !allRequiredDone}
              >
                {isValidating || isSubmitting ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    Submitting...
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
