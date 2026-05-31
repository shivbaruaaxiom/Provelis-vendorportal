'use client';

import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Info,
  MessageSquarePlus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useUploadVendorComplianceDocument } from '@/features/compliance/vendor/hooks/use-upload-vendor-compliance-document';
import { useVendorComplianceDocuments } from '@/features/compliance/vendor/hooks/use-vendor-compliance-documents';
import { useVendorComplianceEligibility } from '@/features/compliance/vendor/hooks/use-vendor-compliance-eligibility';
import { cn } from '@/lib/utils';

type DocumentStatus =
  | 'MISSING'
  | 'PENDING_REVIEW'
  | 'PENDING_REPLACEMENT_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED';

type VersionStatus = 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'SUPERSEDED' | 'EXPIRED';

interface ComplianceVersion {
  version_id: string;
  version_no: number;
  status: VersionStatus;
  file_name: string;
  content_type: string | null;
  file_size_bytes: number | null;
  submitted_at: string;
  submitted_by_name: string | null;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
  review_note: string | null;
  rejection_reason: string | null;
  expires_at: string | null;
}

interface ComplianceDocument {
  document_id: string;
  vendor_id: string;
  document_type: string;
  label: string;
  description: string | null;
  is_custom: boolean;
  is_required: boolean;
  status: DocumentStatus;
  active_version: ComplianceVersion | null;
  pending_version: ComplianceVersion | null;
  versions: ComplianceVersion[];
}

interface ComplianceEligibilityResponse {
  vendor_id: string;
  can_submit_invoice: boolean;
  approved_required_count: number;
  required_count: number;
  pending_review_count: number;
  blockers: Array<{
    document_id: string;
    document_type: string;
    label: string;
    status: string;
    reason: string;
  }>;
}

function formatDate(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatDateInputValue(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateInputValue(value: string) {
  if (!value) return undefined;
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function formatExpiryDateLabel(value: string) {
  if (!value) return 'Select expiry date';
  const parsed = parseDateInputValue(value);
  if (!parsed) return value;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatStatus(status: string) {
  return status
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function statusBadgeClass(status: string) {
  if (status === 'APPROVED') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-400';
  }
  if (status === 'PENDING_REVIEW' || status === 'PENDING_REPLACEMENT_REVIEW') {
    return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-400';
  }
  if (status === 'EXPIRED') {
    return 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-400';
  }
  if (status === 'REJECTED') {
    return 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-400';
  }
  return 'border-muted bg-muted/40 text-muted-foreground';
}

function documentBlocksInvoice(document: ComplianceDocument) {
  if (!document.is_required) return false;
  if (
    document.status === 'PENDING_REPLACEMENT_REVIEW' &&
    document.active_version?.status === 'APPROVED'
  ) {
    return false;
  }
  return document.status !== 'APPROVED';
}

function actionLabel(document: ComplianceDocument) {
  if (document.pending_version) return 'Awaiting review';
  if (document.status === 'MISSING') return 'Upload';
  if (document.status === 'EXPIRED') return 'Upload renewal';
  if (document.status === 'REJECTED') return 'Upload corrected';
  return 'Submit replacement';
}

function versionFileUrl(document: ComplianceDocument, version: ComplianceVersion, download = false) {
  return `/api/vendor/compliance-documents/${encodeURIComponent(document.document_id)}/versions/${encodeURIComponent(version.version_id)}/file${download ? '?download=1' : ''}`;
}

function ticketUrl(document: ComplianceDocument) {
  const version = document.pending_version ?? document.active_version;
  const params = new URLSearchParams({
    complianceDocumentId: document.document_id,
    complianceDocumentLabel: document.label,
  });
  if (version) {
    params.set('complianceVersionId', version.version_id);
  }
  return `/vendor/tickets?${params.toString()}`;
}

function VersionSummary({
  label,
  version,
  tone,
  fileUrl,
}: {
  label: string;
  version: ComplianceVersion;
  tone: 'approved' | 'pending' | 'neutral';
  fileUrl: string;
}) {
  const toneClass =
    tone === 'approved'
      ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/20'
      : tone === 'pending'
        ? 'border-amber-200 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/20'
        : 'bg-muted/30';

  return (
    <div className={`rounded-lg border px-3 py-2 ${toneClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">{label}</span>
          <Badge variant="outline" className={statusBadgeClass(version.status)}>
            {formatStatus(version.status)}
          </Badge>
        </div>
        <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
          <a href={fileUrl} target="_blank" rel="noreferrer">
            <Download className="mr-1 size-3.5" />
            View
          </a>
        </Button>
      </div>
      <p className="mt-1 truncate text-sm font-medium text-foreground">{version.file_name}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        v{version.version_no} uploaded {formatDate(version.submitted_at)}
        {version.expires_at ? `, expires ${formatDate(version.expires_at)}` : ''}
      </p>
      {version.rejection_reason && (
        <p className="mt-1 text-xs font-medium text-destructive">{version.rejection_reason}</p>
      )}
    </div>
  );
}

function UploadDialog({
  document,
  onClose,
  onSubmit,
  isSubmitting,
}: {
  document: ComplianceDocument;
  onClose: () => void;
  onSubmit: (document: ComplianceDocument, file: File, expiresAt: string, note: string) => void;
  isSubmitting: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [expiresAt, setExpiresAt] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const isReplacement = Boolean(document.active_version);
  const selectedExpiryDate = parseDateInputValue(expiresAt);

  function setSelectedFile(selectedFile: File | null) {
    if (!selectedFile) return;
    setFile(selectedFile);
    setError(null);
  }

  function handleSubmit() {
    if (!file) {
      setError('Please attach a file before submitting.');
      return;
    }
    onSubmit(document, file, expiresAt, note);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isReplacement ? 'Submit replacement' : 'Upload document'}</DialogTitle>
          <DialogDescription>
            {document.label} will be sent to Axiom for review. Existing approved documents remain active until a replacement is approved.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-lg border bg-muted/30 p-3">
            <p className="text-sm font-medium text-foreground">{document.label}</p>
            <p className="mt-1 text-xs text-muted-foreground">{document.description || 'Compliance document required by Axiom.'}</p>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">File</label>
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.xlsx,.csv"
              onChange={(event) => {
                setSelectedFile(event.target.files?.[0] ?? null);
                event.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              onDragOver={(event) => {
                event.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={(event) => {
                event.preventDefault();
                setIsDraggingFile(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setIsDraggingFile(false);
                setSelectedFile(event.dataTransfer.files.item(0));
              }}
              className={cn(
                'flex w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-6 py-7 text-center transition-colors',
                file
                  ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/20'
                  : isDraggingFile
                    ? 'border-primary bg-primary/5'
                    : 'border-border bg-muted/20 hover:border-primary/60'
              )}
            >
              {file ? (
                <>
                  <CheckCircle2 className="size-6 text-emerald-600" />
                  <div>
                    <p className="text-sm font-medium text-foreground">{file.name}</p>
                    <p className="text-xs text-muted-foreground">{(file.size / 1024).toFixed(1)} KB</p>
                  </div>
                </>
              ) : (
                <>
                  <Upload className="size-6 text-muted-foreground" />
                  <div>
                    <p className="text-sm font-medium text-foreground">Drag and drop or browse</p>
                    <p className="text-xs text-muted-foreground">PDF, Word, Excel, PNG or JPG. Max 10 MB.</p>
                  </div>
                </>
              )}
            </button>
            {error && <p className="text-xs text-destructive">{error}</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">Expiry date</label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className={cn(
                      'w-full justify-between font-normal',
                      !expiresAt && 'text-muted-foreground'
                    )}
                  >
                    <span>{formatExpiryDateLabel(expiresAt)}</span>
                    <CalendarDays className="size-4 text-muted-foreground" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="z-[60] w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={selectedExpiryDate}
                    onSelect={(value) => {
                      if (!value) return;
                      setExpiresAt(formatDateInputValue(value));
                    }}
                    captionLayout="dropdown"
                    initialFocus
                  />
                </PopoverContent>
              </Popover>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <label className="text-sm font-medium text-foreground">Notes</label>
              <Textarea
                rows={3}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Optional context for Axiom review"
              />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={isSubmitting}>
            <Upload className="mr-1.5 size-4" />
            {isSubmitting ? 'Submitting...' : 'Submit for review'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function UploadToast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div className="fixed bottom-6 right-6 z-50 flex max-w-md items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-lg">
      <CheckCircle2 className="size-5 shrink-0 text-emerald-500" />
      <p className="text-sm font-medium text-foreground">{message}</p>
      <button onClick={onDismiss} className="ml-2 text-muted-foreground hover:text-foreground" aria-label="Dismiss">
        <X className="size-4" />
      </button>
    </div>
  );
}

export default function ComplianceDocumentsPage() {
  const documentsQuery = useVendorComplianceDocuments();
  const eligibilityQuery = useVendorComplianceEligibility();
  const uploadMutation = useUploadVendorComplianceDocument();
  const [uploadTarget, setUploadTarget] = useState<ComplianceDocument | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const documents = (documentsQuery.data?.documents ?? []) as ComplianceDocument[];
  const eligibility = eligibilityQuery.data as ComplianceEligibilityResponse | null | undefined;
  const isLoading = documentsQuery.isLoading || eligibilityQuery.isLoading;
  const isRefreshing = documentsQuery.isFetching || eligibilityQuery.isFetching;
  const error =
    documentsQuery.error instanceof Error
      ? documentsQuery.error.message
      : eligibilityQuery.error instanceof Error
        ? eligibilityQuery.error.message
        : null;

  const fallbackSummary = useMemo(() => {
    const requiredDocs = documents.filter((document) => document.is_required);
    const blockers = requiredDocs.filter(documentBlocksInvoice);
    const pending = documents.filter((document) =>
      ['PENDING_REVIEW', 'PENDING_REPLACEMENT_REVIEW'].includes(document.status),
    );
    return {
      requiredCount: requiredDocs.length,
      approvedRequiredCount: requiredDocs.length - blockers.length,
      blockerCount: blockers.length,
      pendingCount: pending.length,
      canInvoice: blockers.length === 0,
    };
  }, [documents]);

  const summary = {
    requiredCount: eligibility?.required_count ?? fallbackSummary.requiredCount,
    approvedRequiredCount: eligibility?.approved_required_count ?? fallbackSummary.approvedRequiredCount,
    blockerCount: eligibility?.blockers.length ?? fallbackSummary.blockerCount,
    pendingCount: eligibility?.pending_review_count ?? fallbackSummary.pendingCount,
    canInvoice: eligibility?.can_submit_invoice ?? fallbackSummary.canInvoice,
  };

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 5000);
  }

  async function handleUpload(document: ComplianceDocument, file: File, expiresAt: string, note: string) {
    try {
      await uploadMutation.mutateAsync({
        documentType: document.document_type,
        label: document.label,
        description: note || document.description,
        expiresAt,
        file,
      });
      setUploadTarget(null);
      showToast(`"${file.name}" submitted for Axiom review.`);
    } catch (uploadError) {
      showToast(uploadError instanceof Error ? uploadError.message : 'Failed to submit compliance document.');
    }
  }

  async function refreshComplianceDocuments() {
    await Promise.all([documentsQuery.refetch(), eligibilityQuery.refetch()]);
  }

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">Vendor Compliance</p>
          <h1 className="mt-2 text-3xl font-semibold text-foreground">Compliance Documents</h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Upload required compliance documents for Axiom review. Approved documents stay active until Axiom approves a replacement.
          </p>
        </div>
        <Badge
          variant="outline"
          className={
            summary.canInvoice
              ? 'w-fit border-emerald-200 bg-emerald-50 px-3 py-1 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-400'
              : 'w-fit border-red-200 bg-red-50 px-3 py-1 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-400'
          }
        >
          {summary.canInvoice ? 'Invoice submission available' : 'Invoice submission blocked'}
        </Badge>
      </section>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm font-medium text-destructive">
          {error}
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center gap-3">
            {summary.canInvoice ? (
              <ShieldCheck className="size-5 text-emerald-600" />
            ) : (
              <ShieldAlert className="size-5 text-destructive" />
            )}
            <div>
              <p className="text-xs font-medium uppercase text-muted-foreground">Invoice eligibility</p>
              <p className={`text-lg font-semibold ${summary.canInvoice ? 'text-emerald-600' : 'text-destructive'}`}>
                {summary.canInvoice ? 'Allowed' : `${summary.blockerCount} blockers`}
              </p>
            </div>
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="size-5 text-emerald-600" />
            <div>
              <p className="text-xs font-medium uppercase text-muted-foreground">Required approved</p>
              <p className="text-lg font-semibold text-foreground">
                {summary.approvedRequiredCount} of {summary.requiredCount}
              </p>
            </div>
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <Clock className="size-5 text-amber-600" />
            <div>
              <p className="text-xs font-medium uppercase text-muted-foreground">Awaiting review</p>
              <p className="text-lg font-semibold text-foreground">{summary.pendingCount} uploads</p>
            </div>
          </div>
        </Card>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-800 dark:bg-amber-950/20">
        <div className="flex items-start gap-3">
          <Info className="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-400" />
          <div>
            <p className="text-sm font-medium text-amber-900 dark:text-amber-300">Review-controlled replacement flow</p>
            <p className="mt-1 text-sm text-amber-800/80 dark:text-amber-300/80">
              You can submit new files, but approved documents cannot be deleted or overwritten from the vendor side. Replacements become active only after Axiom approval.
            </p>
          </div>
        </div>
      </div>

      <Card className="overflow-hidden p-0">
        <div className="flex flex-col gap-2 border-b px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-foreground">Required document categories</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              These requirements are loaded from the backend and can be updated when the final list is approved.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refreshComplianceDocuments()}
            disabled={isRefreshing}
          >
            <RefreshCw className="mr-1.5 size-3.5" />
            {isRefreshing ? 'Refreshing...' : 'Refresh'}
          </Button>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="min-w-[280px]">Document</TableHead>
                <TableHead className="min-w-[320px]">Current file</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Invoice gate</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                    Loading compliance documents...
                  </TableCell>
                </TableRow>
              )}
              {!isLoading && documents.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                    No compliance document requirements are available yet.
                  </TableCell>
                </TableRow>
              )}
              {documents.map((document) => (
                <TableRow key={document.document_id}>
                  <TableCell>
                    <div className="flex items-start gap-3">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-background">
                        <FileText className="size-5 text-muted-foreground" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium text-foreground">{document.label}</p>
                          {document.is_required && <Badge variant="secondary">Required</Badge>}
                        </div>
                        <p className="mt-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{document.document_type}</p>
                        <p className="mt-1 max-w-md text-sm text-muted-foreground">{document.description || 'Compliance document required by Axiom.'}</p>
                        {document.versions.find((version) => version.status === 'REJECTED')?.rejection_reason && (
                          <p className="mt-2 text-xs font-medium text-destructive">
                            {document.versions.find((version) => version.status === 'REJECTED')?.rejection_reason}
                          </p>
                        )}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="space-y-2">
                      {document.active_version && (
                        <VersionSummary
                          label={document.active_version.status === 'EXPIRED' ? 'Expired active file' : 'Active approved file'}
                          version={document.active_version}
                          tone={document.active_version.status === 'APPROVED' ? 'approved' : 'neutral'}
                          fileUrl={versionFileUrl(document, document.active_version)}
                        />
                      )}
                      {document.pending_version && (
                        <VersionSummary
                          label={document.active_version ? 'Pending replacement' : 'Pending first approval'}
                          version={document.pending_version}
                          tone="pending"
                          fileUrl={versionFileUrl(document, document.pending_version)}
                        />
                      )}
                      {!document.active_version && !document.pending_version && (
                        <p className="text-sm italic text-muted-foreground">No file uploaded yet</p>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={statusBadgeClass(document.status)}>
                      {formatStatus(document.status)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {documentBlocksInvoice(document) ? (
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium text-destructive">
                        <AlertCircle className="size-4" />
                        Blocks invoicing
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium text-emerald-600">
                        <CheckCircle2 className="size-4" />
                        Clear
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button asChild size="sm" variant="outline">
                        <Link href={ticketUrl(document)}>
                          <MessageSquarePlus className="mr-1.5 size-3.5" />
                          Raise ticket
                        </Link>
                      </Button>
                      <Button
                        size="sm"
                        variant={document.status === 'APPROVED' ? 'outline' : 'default'}
                        disabled={Boolean(document.pending_version)}
                        onClick={() => setUploadTarget(document)}
                      >
                        {document.status === 'APPROVED' ? (
                          <RefreshCw className="mr-1.5 size-3.5" />
                        ) : (
                          <Upload className="mr-1.5 size-3.5" />
                        )}
                        {actionLabel(document)}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      {uploadTarget && (
        <UploadDialog
          document={uploadTarget}
          onClose={() => setUploadTarget(null)}
          onSubmit={handleUpload}
          isSubmitting={uploadMutation.isPending}
        />
      )}

      {toast && <UploadToast message={toast} onDismiss={() => setToast(null)} />}
    </div>
  );
}
