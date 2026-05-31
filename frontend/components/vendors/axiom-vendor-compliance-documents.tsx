'use client';

import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  History,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useApproveAxiomComplianceDocument } from '@/features/vendors/axiom/hooks/use-approve-axiom-compliance-document';
import { useAxiomVendorComplianceDocuments } from '@/features/vendors/axiom/hooks/use-axiom-vendor-compliance-documents';
import { useAxiomVendorComplianceEligibility } from '@/features/vendors/axiom/hooks/use-axiom-vendor-compliance-eligibility';
import { useRejectAxiomComplianceDocument } from '@/features/vendors/axiom/hooks/use-reject-axiom-compliance-document';
import {
  type AxiomVendorDetail,
  type ComplianceDocument,
  type ComplianceEligibilityResponse,
  type ComplianceVersion,
} from '@/features/vendors/axiom/types';

interface AxiomVendorComplianceDocumentsProps {
  vendor: AxiomVendorDetail;
}

const HIGH_RISK_DOCUMENT_TYPES = new Set(['W9', 'BANK_DETAILS']);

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

function isInvoiceBlocking(document: ComplianceDocument) {
  if (!document.is_required) return false;
  if (document.status === 'PENDING_REPLACEMENT_REVIEW' && document.active_version?.status === 'APPROVED') {
    return false;
  }
  return document.status !== 'APPROVED';
}

function versionFileUrl(document: ComplianceDocument, version: ComplianceVersion, download = false) {
  return `/api/axiom/compliance-documents/${encodeURIComponent(document.document_id)}/versions/${encodeURIComponent(version.version_id)}/file${download ? '?download=1' : ''}`;
}

function highRiskConfirmationPhrase(document: ComplianceDocument) {
  if (!HIGH_RISK_DOCUMENT_TYPES.has(document.document_type)) return null;
  if (document.document_type === 'BANK_DETAILS') return 'APPROVE BANK DETAILS';
  return `APPROVE ${document.document_type}`;
}

function invoiceEligibilityImpactMessage(action: 'approved' | 'rejected', eligibility?: ComplianceEligibilityResponse) {
  const actionLabel = action === 'approved' ? 'Document approved.' : 'Document rejected.';
  if (!eligibility) {
    return `${actionLabel} Refreshing compliance eligibility.`;
  }
  if (eligibility.can_submit_invoice) {
    return `${actionLabel} Invoice eligibility is now clear.`;
  }
  const blockerLabel = eligibility.blockers.length === 1 ? 'blocker remains' : 'blockers remain';
  return `${actionLabel} Invoice eligibility is still blocked: ${eligibility.blockers.length} ${blockerLabel}.`;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : null;
}

function VersionLine({
  label,
  version,
  fileUrl,
  emphasis,
  compact = false,
}: {
  label: string;
  version: ComplianceVersion;
  fileUrl: string;
  emphasis?: 'approved' | 'pending';
  compact?: boolean;
}) {
  return (
    <div
      className={`rounded-lg border ${compact ? 'px-2.5 py-2' : 'px-3 py-2'} ${
        emphasis === 'approved'
          ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/20'
          : emphasis === 'pending'
            ? 'border-amber-200 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/20'
            : 'bg-muted/30'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">{label}</span>
          <Badge variant="outline" className={statusBadgeClass(version.status)}>
            {formatStatus(version.status)}
          </Badge>
        </div>
        <div className="flex gap-1">
          <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
            <a href={fileUrl} target="_blank" rel="noreferrer">
              <Eye className={`${compact ? '' : 'mr-1'} size-3.5`} />
              {!compact && 'Preview'}
            </a>
          </Button>
          <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
            <a href={`${fileUrl}${fileUrl.includes('?') ? '&' : '?'}download=1`}>
              <Download className={`${compact ? '' : 'mr-1'} size-3.5`} />
              {!compact && 'Download'}
            </a>
          </Button>
        </div>
      </div>
      <p className="mt-1 truncate text-sm font-medium text-foreground">{version.file_name}</p>
      {!compact && (
        <p className="mt-0.5 text-xs text-muted-foreground">
          v{version.version_no} uploaded {formatDate(version.submitted_at)}
          {version.submitted_by_name ? ` by ${version.submitted_by_name}` : ''}
          {version.expires_at ? `, expires ${formatDate(version.expires_at)}` : ''}
        </p>
      )}
      {compact && (
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          v{version.version_no} - {formatDate(version.submitted_at)}
          {version.submitted_by_name ? ` - ${version.submitted_by_name}` : ''}
          {version.expires_at ? ` - expires ${formatDate(version.expires_at)}` : ''}
        </p>
      )}
      {version.rejection_reason && (
        <p className="mt-1 text-xs font-medium text-destructive">{version.rejection_reason}</p>
      )}
    </div>
  );
}

export function AxiomVendorComplianceDocuments({ vendor }: AxiomVendorComplianceDocumentsProps) {
  const documentsQuery = useAxiomVendorComplianceDocuments(vendor.vendor_id);
  const eligibilityQuery = useAxiomVendorComplianceEligibility(vendor.vendor_id);
  const approveMutation = useApproveAxiomComplianceDocument(vendor.vendor_id);
  const rejectMutation = useRejectAxiomComplianceDocument(vendor.vendor_id);
  const [historyDocument, setHistoryDocument] = useState<ComplianceDocument | null>(null);
  const [approveTarget, setApproveTarget] = useState<ComplianceDocument | null>(null);
  const [approveConfirmation, setApproveConfirmation] = useState('');
  const [rejectTarget, setRejectTarget] = useState<ComplianceDocument | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const documents = documentsQuery.data?.documents ?? [];
  const eligibility = eligibilityQuery.data ?? null;
  const isLoading = documentsQuery.isPending || eligibilityQuery.isPending;
  const actionDocumentId =
    approveMutation.isPending && approveTarget
      ? approveTarget.document_id
      : rejectMutation.isPending && rejectTarget
        ? rejectTarget.document_id
        : null;
  const queryError =
    getErrorMessage(documentsQuery.error) ?? getErrorMessage(eligibilityQuery.error);

  const fallbackSummary = useMemo(() => {
    const requiredDocs = documents.filter((document) => document.is_required);
    const blockers = documents.filter(isInvoiceBlocking);
    const pending = documents.filter((document) =>
      ['PENDING_REVIEW', 'PENDING_REPLACEMENT_REVIEW'].includes(document.status),
    ).length;

    return {
      approvedRequired: requiredDocs.length - blockers.length,
      requiredCount: requiredDocs.length,
      pending,
      blockers,
      canInvoice: blockers.length === 0,
    };
  }, [documents]);

  const summary = {
    approvedRequired: eligibility?.approved_required_count ?? fallbackSummary.approvedRequired,
    requiredCount: eligibility?.required_count ?? fallbackSummary.requiredCount,
    pending: eligibility?.pending_review_count ?? fallbackSummary.pending,
    blockers: eligibility?.blockers ?? fallbackSummary.blockers,
    canInvoice: eligibility?.can_submit_invoice ?? fallbackSummary.canInvoice,
  };

  async function handleApprove() {
    if (!approveTarget?.pending_version) return;

    const documentId = approveTarget.document_id;
    const reviewNote = approveTarget.active_version
      ? 'Approved replacement from Axiom vendor detail view.'
      : 'Approved first compliance document from Axiom vendor detail view.';

    setError(null);
    try {
      const payload = await approveMutation.mutateAsync({
        documentId,
        reviewNote,
      });
      setApproveTarget(null);
      setApproveConfirmation('');
      setMessage(invoiceEligibilityImpactMessage('approved', payload.eligibility));
    } catch (approveError) {
      setError(approveError instanceof Error ? approveError.message : 'Failed to approve document.');
    }
  }

  async function handleReject() {
    if (!rejectTarget) return;
    const reason = rejectionReason.trim();
    if (!reason) return;

    setError(null);
    try {
      const payload = await rejectMutation.mutateAsync({
        documentId: rejectTarget.document_id,
        rejectionReason: reason,
      });
      setRejectTarget(null);
      setRejectionReason('');
      setMessage(invoiceEligibilityImpactMessage('rejected', payload.eligibility));
    } catch (rejectError) {
      setError(rejectError instanceof Error ? rejectError.message : 'Failed to reject document.');
    }
  }

  const approveConfirmationPhrase = approveTarget ? highRiskConfirmationPhrase(approveTarget) : null;
  const canSubmitApproval =
    Boolean(approveTarget?.pending_version) &&
    !actionDocumentId &&
    (!approveConfirmationPhrase || approveConfirmation.trim() === approveConfirmationPhrase);
  const canSubmitRejection = Boolean(rejectTarget && rejectionReason.trim() && !actionDocumentId);

  return (
    <section className="space-y-6">
      {message && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200/70 bg-emerald-50/70 p-4 dark:border-emerald-800/50 dark:bg-emerald-950/20">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 size-5 text-emerald-600 dark:text-emerald-400" />
            <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">{message}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setMessage(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {(error || queryError) && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm font-medium text-destructive">
          {error || queryError}
        </div>
      )}

      <div className="flex flex-col gap-4 border-b pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-base font-semibold text-foreground">Compliance documents</h2>
          <p className="mt-1 text-sm text-muted-foreground">{vendor.vendor_name} document review workspace</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3 lg:min-w-[620px]">
          <div
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${
              summary.canInvoice
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-400'
                : 'border-red-200 bg-red-50/70 text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-400'
            }`}
          >
            {summary.canInvoice ? <ShieldCheck className="size-4 shrink-0" /> : <ShieldAlert className="size-4 shrink-0" />}
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase text-muted-foreground">Invoice eligibility</p>
              <p className="truncate text-sm font-semibold">{summary.canInvoice ? 'Allowed' : `${summary.blockers.length} blockers`}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg border bg-muted/20 px-3 py-2">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase text-muted-foreground">Required approved</p>
              <p className="truncate text-sm font-semibold text-foreground">{summary.approvedRequired} of {summary.requiredCount}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg border bg-muted/20 px-3 py-2">
            <Clock className="size-4 shrink-0 text-amber-600" />
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase text-muted-foreground">Awaiting review</p>
              <p className="truncate text-sm font-semibold text-foreground">{summary.pending} uploads</p>
            </div>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="min-w-[300px]">Document</TableHead>
              <TableHead className="min-w-[360px]">File submitted</TableHead>
              <TableHead className="whitespace-nowrap">Status</TableHead>
              <TableHead className="whitespace-nowrap">Invoice gate</TableHead>
              <TableHead className="text-right whitespace-nowrap">Action</TableHead>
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
            {!isLoading && !queryError && documents.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                  No compliance document records are available.
                </TableCell>
              </TableRow>
            )}
            {documents.map((document) => (
              <TableRow key={document.document_id} className="align-middle">
                <TableCell className="py-3">
                  <div className="flex items-center gap-3">
                    <div className={`flex shrink-0 items-center justify-center rounded-xl border p-2 shadow-sm ${document.status === 'APPROVED' ? 'border-emerald-100 bg-emerald-50 text-emerald-600 dark:border-emerald-800/50 dark:bg-emerald-900/20 dark:text-emerald-400' : 'bg-background'}`}>
                      <FileText className="size-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-medium leading-none text-foreground">{document.label}</h3>
                        {document.is_required ? (
                          <Badge variant="secondary" className="px-1.5 py-0 text-[10px] leading-tight">Required</Badge>
                        ) : (
                          <Badge variant="outline" className="px-1.5 py-0 text-[10px] leading-tight text-muted-foreground">Optional</Badge>
                        )}
                      </div>
                      <span className="mt-1 block text-xs font-medium uppercase tracking-wider text-muted-foreground">{document.document_type}</span>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="py-3">
                  <div className="max-w-xl space-y-2">
                    {document.pending_version ? (
                      <VersionLine
                        label={document.active_version ? 'Pending replacement' : 'Pending first approval'}
                        version={document.pending_version}
                        fileUrl={versionFileUrl(document, document.pending_version)}
                        emphasis="pending"
                        compact
                      />
                    ) : document.active_version ? (
                      <VersionLine
                        label={document.active_version.status === 'EXPIRED' ? 'Expired active file' : 'Active approved'}
                        version={document.active_version}
                        fileUrl={versionFileUrl(document, document.active_version)}
                        emphasis={document.active_version.status === 'APPROVED' ? 'approved' : undefined}
                        compact
                      />
                    ) : (
                      <p className="w-fit rounded-lg border border-dashed px-3 py-2 text-sm italic text-muted-foreground">No document uploaded yet</p>
                    )}
                    {document.pending_version && document.active_version && (
                      <p className="text-xs text-muted-foreground">
                        Current approved file remains active until this replacement is approved.
                      </p>
                    )}
                  </div>
                </TableCell>
                <TableCell className="whitespace-nowrap py-3">
                  <Badge variant="outline" className={statusBadgeClass(document.status)}>
                    {formatStatus(document.status)}
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap py-3">
                  {isInvoiceBlocking(document) ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-destructive">
                      <AlertCircle className="size-4" />
                      Blocks invoicing
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600">
                      <CheckCircle2 className="size-4" />
                      Clear
                    </span>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap py-3 text-right">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => setHistoryDocument(document)}>
                      <History className="mr-1.5 size-3.5" />
                      History
                    </Button>
                    {document.pending_version && (
                      <>
                        <Button
                          size="sm"
                          disabled={actionDocumentId === document.document_id}
                          onClick={() => {
                            setApproveTarget(document);
                            setApproveConfirmation('');
                          }}
                        >
                          <CheckCircle2 className="mr-1.5 size-3.5" />
                          Approve
                        </Button>
                        <Button variant="outline" size="sm" disabled={actionDocumentId === document.document_id} onClick={() => setRejectTarget(document)}>
                          <XCircle className="mr-1.5 size-3.5" />
                          Reject
                        </Button>
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog
        open={approveTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setApproveTarget(null);
            setApproveConfirmation('');
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Approve compliance document?</DialogTitle>
            <DialogDescription>
              {approveTarget?.active_version
                ? 'This will make the pending file active and supersede the current approved file.'
                : 'This may unblock invoice submission if all other required documents are approved.'}
            </DialogDescription>
          </DialogHeader>
          {approveTarget && (
            <div className="space-y-4">
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                <div className="flex gap-2">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <p>
                    Approval activates this upload for compliance and invoice eligibility. Review the file before
                    approving.
                  </p>
                </div>
              </div>
              {approveTarget.active_version && (
                <VersionLine
                  label="Current active file"
                  version={approveTarget.active_version}
                  fileUrl={versionFileUrl(approveTarget, approveTarget.active_version)}
                  emphasis="approved"
                />
              )}
              {approveTarget.pending_version && (
                <VersionLine
                  label={approveTarget.active_version ? 'Pending file to activate' : 'Pending file to approve'}
                  version={approveTarget.pending_version}
                  fileUrl={versionFileUrl(approveTarget, approveTarget.pending_version)}
                  emphasis="pending"
                />
              )}
              {approveConfirmationPhrase && (
                <div className="space-y-2">
                  <p className="text-sm font-medium text-foreground">
                    Type <span className="font-semibold">{approveConfirmationPhrase}</span> to confirm this high-risk
                    approval.
                  </p>
                  <Input
                    value={approveConfirmation}
                    onChange={(event) => setApproveConfirmation(event.target.value)}
                    placeholder={approveConfirmationPhrase}
                    autoComplete="off"
                  />
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setApproveTarget(null);
                setApproveConfirmation('');
              }}
            >
              Cancel
            </Button>
            <Button disabled={!canSubmitApproval} onClick={() => void handleApprove()}>
              {actionDocumentId === approveTarget?.document_id ? 'Approving...' : 'Approve document'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={rejectTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRejectTarget(null);
            setRejectionReason('');
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject document?</DialogTitle>
            <DialogDescription>
              The uploaded version will be rejected. Any existing approved version remains active.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={rejectionReason}
            onChange={(event) => setRejectionReason(event.target.value)}
            placeholder="Reason visible to internal audit and later vendor notification"
            rows={4}
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setRejectTarget(null);
                setRejectionReason('');
              }}
            >
              Cancel
            </Button>
            <Button variant="destructive" disabled={!canSubmitRejection} onClick={() => void handleReject()}>
              {actionDocumentId ? 'Rejecting...' : 'Reject document'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={historyDocument !== null} onOpenChange={(open) => !open && setHistoryDocument(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{historyDocument?.label ?? 'Document'} History</DialogTitle>
            <DialogDescription>Approved, rejected, and superseded versions retained for audit.</DialogDescription>
          </DialogHeader>
          {historyDocument && (
            <div className="space-y-3">
              {[
                historyDocument.pending_version,
                historyDocument.active_version,
                ...historyDocument.versions,
              ]
                .filter(Boolean)
                .map((version) => (
                  <VersionLine
                    key={(version as ComplianceVersion).version_id}
                    label={`Version ${(version as ComplianceVersion).version_no}`}
                    version={version as ComplianceVersion}
                    fileUrl={versionFileUrl(historyDocument, version as ComplianceVersion)}
                  />
                ))}
              {!historyDocument.pending_version && !historyDocument.active_version && historyDocument.versions.length === 0 && (
                <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                  No document versions have been submitted.
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setHistoryDocument(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
