'use client';

import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Download,
  FileSignature,
  Info,
  MessageSquarePlus,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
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

function statusChipClass(status: string) {
  if (status === 'APPROVED') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400';
  }
  if (status === 'PENDING_REVIEW' || status === 'PENDING_REPLACEMENT_REVIEW') {
    return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400';
  }
  if (status === 'EXPIRED') {
    return 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-400';
  }
  if (status === 'REJECTED') {
    return 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400';
  }
  return 'border-border bg-muted text-muted-foreground';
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

// Compliance document types that are satisfied by signing in the Agreements
// module (native ACA e-signature) rather than by uploading a file. For these,
// the primary action is "Sign in Agreements" — manual upload stays only as a
// quiet fallback for a vendor bringing a pre-signed copy from outside.
const ACA_SIGNABLE_DOCUMENT_TYPES = new Set(['SSA']);

function isAcaSignable(document: ComplianceDocument) {
  return ACA_SIGNABLE_DOCUMENT_TYPES.has(document.document_type.toUpperCase());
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
          <div className="border border-border bg-muted/30 px-3 py-2">
            <p className="text-sm font-medium text-foreground">{document.label}</p>
            <p className="mt-1 text-xs text-muted-foreground">{document.description || 'Compliance document required by Axiom.'}</p>
          </div>

          <div className="space-y-2">
            <label className="ax-label text-muted-foreground">File</label>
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
                'flex w-full flex-col items-center justify-center gap-2 border border-dashed px-6 py-6 text-center transition-colors',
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
              <label className="ax-label text-muted-foreground">Expiry date</label>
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
              <label className="ax-label text-muted-foreground">Notes</label>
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
            {isSubmitting ? 'Submitting…' : 'Submit for review'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function UploadToast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div className="fixed bottom-6 right-6 z-50 flex max-w-md items-center gap-3 border border-border bg-card px-4 py-3 shadow-lg">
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
    <div className="space-y-3">
      {error && (
        <p className="border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm font-medium text-destructive">
          {error}
        </p>
      )}

      {/* KPI strip — eligibility carries the invoice-gate signal, no floating badge */}
      <div className="flex flex-wrap items-stretch border border-border bg-card">
        <div className="flex items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0">
          <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Invoice eligibility
          </span>
          <span
            className={cn(
              'text-sm font-bold tabular-nums',
              summary.canInvoice
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-destructive',
            )}
          >
            {summary.canInvoice ? 'Allowed' : `${summary.blockerCount} blocked`}
          </span>
        </div>
        <div className="flex items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0">
          <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Required approved
          </span>
          <span className="text-sm font-bold tabular-nums text-foreground">
            {summary.approvedRequiredCount} of {summary.requiredCount}
          </span>
        </div>
        <div className="flex items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0">
          <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Awaiting review
          </span>
          <span
            className={cn(
              'text-sm font-bold tabular-nums',
              summary.pendingCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-foreground',
            )}
          >
            {summary.pendingCount}
          </span>
          <span className="hidden text-[11px] text-muted-foreground lg:inline">
            upload{summary.pendingCount === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {/* Replacement-flow note — one line, square */}
      <div className="flex items-start gap-2 border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm dark:border-amber-800 dark:bg-amber-950/20">
        <Info className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
        <p className="text-amber-900 dark:text-amber-300">
          <span className="font-medium">Review-controlled replacement flow.</span>{' '}
          <span className="text-amber-800/80 dark:text-amber-300/80">
            You can submit new files, but approved documents cannot be deleted or overwritten from
            the vendor side — replacements become active only after Axiom approval.
          </span>
        </p>
      </div>

      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
          <div className="flex items-baseline gap-2">
            <p className="ax-label text-foreground">Required documents</p>
            <span className="text-[11px] text-muted-foreground">{documents.length}</span>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => void refreshComplianceDocuments()}
            disabled={isRefreshing}
          >
            <RefreshCw className={cn('mr-1.5 size-3.5', isRefreshing && 'animate-spin')} />
            {isRefreshing ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="ax-label">Document</TableHead>
                <TableHead className="ax-label">Type</TableHead>
                <TableHead className="ax-label min-w-[220px]">Current file</TableHead>
                <TableHead className="ax-label">Expires</TableHead>
                <TableHead className="ax-label">Status</TableHead>
                <TableHead className="ax-label">Gate</TableHead>
                <TableHead className="ax-label text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={7} className="py-6 text-center text-sm text-muted-foreground">
                    Loading compliance documents…
                  </TableCell>
                </TableRow>
              )}
              {!isLoading && documents.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="py-6 text-center text-sm text-muted-foreground">
                    No compliance document requirements are available yet.
                  </TableCell>
                </TableRow>
              )}
              {documents.map((document) => {
                const primary = document.active_version ?? document.pending_version;
                const rejection = document.versions.find(
                  (version) => version.status === 'REJECTED',
                )?.rejection_reason;
                const blocks = documentBlocksInvoice(document);
                // For ACA-backed docs (SSA) that still need a signature, steer the
                // vendor to sign in Agreements rather than upload a file.
                const needsSignature =
                  isAcaSignable(document) &&
                  !document.pending_version &&
                  document.status !== 'APPROVED';
                return (
                  <TableRow key={document.document_id}>
                    <TableCell className="align-top">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="font-medium text-foreground"
                          title={document.description || undefined}
                        >
                          {document.label}
                        </span>
                        {document.is_required && (
                          <span className="inline-flex items-center border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                            Required
                          </span>
                        )}
                      </div>
                      {rejection && (
                        <p className="mt-0.5 text-xs font-medium text-destructive">{rejection}</p>
                      )}
                    </TableCell>
                    <TableCell className="align-top whitespace-nowrap font-mono text-xs text-muted-foreground">
                      {document.document_type}
                    </TableCell>
                    <TableCell className="align-top">
                      {primary ? (
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <a
                              href={versionFileUrl(document, primary)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex max-w-[16rem] items-center gap-1.5 truncate font-mono text-xs text-primary hover:underline"
                              title={`v${primary.version_no} · uploaded ${formatDate(primary.submitted_at) ?? '—'}`}
                            >
                              <Download className="size-3.5 shrink-0" />
                              <span className="truncate">{primary.file_name}</span>
                            </a>
                          </div>
                          {document.active_version && document.pending_version ? (
                            <span className="inline-flex items-center border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400">
                              Replacement in review
                            </span>
                          ) : !document.active_version && document.pending_version ? (
                            <span className="inline-flex items-center border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400">
                              Pending first approval
                            </span>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">
                              v{primary.version_no} · {formatDate(primary.submitted_at)}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-sm text-muted-foreground/60">No file</span>
                      )}
                    </TableCell>
                    <TableCell className="align-top whitespace-nowrap text-xs text-muted-foreground">
                      {formatDate(primary?.expires_at) ?? '—'}
                    </TableCell>
                    <TableCell className="align-top">
                      <span
                        className={cn(
                          'inline-flex items-center border px-2 py-0.5 text-[10px] font-medium',
                          statusChipClass(document.status),
                        )}
                      >
                        {formatStatus(document.status)}
                      </span>
                    </TableCell>
                    <TableCell className="align-top">
                      {blocks ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-destructive">
                          <AlertCircle className="size-3.5" />
                          Blocks
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="size-3.5" />
                          Clear
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="align-top text-right">
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button asChild size="sm" variant="outline" className="h-7 px-2 text-xs">
                          <Link href={ticketUrl(document)}>
                            <MessageSquarePlus className="mr-1 size-3.5" />
                            Raise ticket
                          </Link>
                        </Button>
                        {needsSignature ? (
                          <>
                            {/* Primary path for agreement-backed docs: sign in-portal.
                                Signing auto-creates the approved version (no upload). */}
                            <Button asChild size="sm" className="h-7 px-2 text-xs">
                              <Link href="/vendor/agreements">
                                <FileSignature className="mr-1 size-3.5" />
                                Sign in Agreements
                              </Link>
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs text-muted-foreground"
                              onClick={() => setUploadTarget(document)}
                            >
                              Upload signed copy
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            variant={document.status === 'APPROVED' ? 'outline' : 'default'}
                            className="h-7 px-2 text-xs"
                            disabled={Boolean(document.pending_version)}
                            onClick={() => setUploadTarget(document)}
                          >
                            {document.status === 'APPROVED' ? (
                              <RefreshCw className="mr-1 size-3.5" />
                            ) : (
                              <Upload className="mr-1 size-3.5" />
                            )}
                            {actionLabel(document)}
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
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
