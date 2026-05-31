'use client';

import { Check, ChevronsUpDown, Paperclip, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useCreateVendorTicket } from '@/features/tickets/vendor/hooks/use-create-vendor-ticket';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { ComplianceDocument } from '@/features/compliance/vendor/types';
import type { TicketCategory } from '@/lib/tickets';
import { cn } from '@/lib/utils';

const PRIORITY_OPTIONS = [
  { label: 'Low', value: 'LOW' },
  { label: 'Medium', value: 'NORMAL' },
  { label: 'High', value: 'HIGH' },
  { label: 'Urgent', value: 'URGENT' },
] as const;

const CATEGORY_OPTIONS = [
  { label: 'Invoice Submission Help', value: 'INVOICE_SUBMISSION_HELP' },
  { label: 'Invoice Status', value: 'INVOICE_STATUS' },
  { label: 'Compliance Document Issue', value: 'COMPLIANCE_DOCUMENT_ISSUE' },
  { label: 'PO Not Found', value: 'PO_NOT_FOUND' },
  { label: 'PO Mismatch', value: 'PO_MISMATCH' },
  { label: 'Hours Dispute', value: 'HOURS_DISPUTE' },
  { label: 'Rate Dispute', value: 'RATE_DISPUTE' },
  { label: 'Payment Query', value: 'PAYMENT_QUERY' },
  { label: 'Technical Support', value: 'TECH_SUPPORT' },
  { label: 'Other', value: 'OTHER' },
] as const;

export interface InvoiceOption {
  invoice_id: string;
  vendor_invoice_number: string;
  period_label: string | null;
  amount: string | number | null;
  status: string;
}

interface MultiSelectOption {
  value: string;
  label: string;
  description?: string;
}

interface VendorTicketCreateFormProps {
  initialSubject?: string;
  initialCategory?: TicketCategory;
  linkedInvoiceId?: string | null;
  invoiceContextLabel?: string | null;
  invoiceOptions?: InvoiceOption[];
  invoiceOptionsError?: string | null;
  isLoadingInvoiceOptions?: boolean;
  linkedComplianceDocumentId?: string | null;
  linkedComplianceDocumentVersionId?: string | null;
  complianceDocumentContextLabel?: string | null;
  complianceDocumentOptions?: ComplianceDocument[];
  complianceDocumentOptionsError?: string | null;
  isLoadingComplianceDocumentOptions?: boolean;
  className?: string;
  onCreated?: () => void;
}

export function VendorTicketCreateForm({
  initialSubject = '',
  initialCategory = 'INVOICE_SUBMISSION_HELP',
  linkedInvoiceId = null,
  invoiceContextLabel = null,
  invoiceOptions = [],
  invoiceOptionsError = null,
  isLoadingInvoiceOptions = false,
  linkedComplianceDocumentId = null,
  linkedComplianceDocumentVersionId = null,
  complianceDocumentContextLabel = null,
  complianceDocumentOptions = [],
  complianceDocumentOptionsError = null,
  isLoadingComplianceDocumentOptions = false,
  className,
  onCreated,
}: VendorTicketCreateFormProps) {
  const router = useRouter();
  const createTicketMutation = useCreateVendorTicket();
  const [subject, setSubject] = useState(initialSubject);
  const [category, setCategory] = useState<TicketCategory>(initialCategory);
  const [priority, setPriority] =
    useState<(typeof PRIORITY_OPTIONS)[number]['value']>('NORMAL');
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>(
    linkedInvoiceId ? [linkedInvoiceId] : []
  );
  const [selectedComplianceLinks, setSelectedComplianceLinks] = useState<string[]>(
    linkedComplianceDocumentId
      ? [buildComplianceLinkValue(linkedComplianceDocumentId, linkedComplianceDocumentVersionId)]
      : []
  );
  const [attachments, setAttachments] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resolvedComplianceLinks = selectedComplianceLinks
    .map(parseComplianceLinkValue)
    .filter((link): link is [string, string | null] => Boolean(link[0]));
  const primaryComplianceLink = resolvedComplianceLinks[0] ?? [null, null];
  const invoiceDropdownOptions = includeContextOption(
    invoiceOptions.map((inv) => ({
      value: inv.invoice_id,
      label: inv.vendor_invoice_number,
      description: [
        inv.period_label,
        inv.amount !== null ? `$${Number(inv.amount).toLocaleString()}` : null,
        formatStatus(inv.status),
      ]
        .filter(Boolean)
        .join(' - '),
    })),
    linkedInvoiceId,
    invoiceContextLabel
  );
  const complianceDropdownOptions = includeContextOption(
    complianceDocumentOptions.map((document) => {
      const version = document.pending_version ?? document.active_version;
      return {
        value: buildComplianceLinkValue(document.document_id, version?.version_id ?? null),
        label: document.label,
        description: [
          formatStatus(document.status),
          version ? `v${version.version_no} ${formatStatus(version.status)}` : null,
        ]
          .filter(Boolean)
          .join(' - '),
      };
    }),
    linkedComplianceDocumentId
      ? buildComplianceLinkValue(linkedComplianceDocumentId, linkedComplianceDocumentVersionId)
      : null,
    complianceDocumentContextLabel
  );
  const canSubmit = subject.trim().length > 0 && category.trim().length > 0 && !isSubmitting;
  const attachmentSummary = attachments.reduce((sum, file) => sum + file.size, 0) / (1024 * 1024);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const formData = new FormData();
      formData.set('subject', subject.trim());
      formData.set('category', category);
      formData.set('priority', priority);
      selectedInvoiceIds.forEach((invoiceId) => {
        formData.append('linked_invoice_ids', invoiceId);
      });
      if (selectedInvoiceIds[0]) {
        formData.set('linked_invoice_id', selectedInvoiceIds[0]);
      }
      if (resolvedComplianceLinks.length > 0) {
        formData.set(
          'linked_compliance_documents',
          JSON.stringify(
            resolvedComplianceLinks.map(([documentId, versionId]) => ({
              document_id: documentId,
              version_id: versionId,
            }))
          )
        );
      }
      if (primaryComplianceLink[0]) {
        formData.set('linked_compliance_document_id', primaryComplianceLink[0]);
      }
      if (primaryComplianceLink[1]) {
        formData.set('linked_compliance_document_version_id', primaryComplianceLink[1]);
      }
      attachments.forEach((file) => {
        formData.append('attachments', file);
      });

      const payload = await createTicketMutation.mutateAsync(formData);

      setSubject(initialSubject);
      setCategory(initialCategory);
      setPriority('NORMAL');
      setSelectedInvoiceIds(linkedInvoiceId ? [linkedInvoiceId] : []);
      setSelectedComplianceLinks(
        linkedComplianceDocumentId
          ? [buildComplianceLinkValue(linkedComplianceDocumentId, linkedComplianceDocumentVersionId)]
          : []
      );
      setAttachments([]);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      onCreated?.();
      router.push(`/vendor/tickets/${payload.ticket_id}`);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Failed to create ticket.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card className={cn('p-6', className)}>
      <h2 className="text-lg font-semibold text-foreground">Raise new ticket</h2>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        Start with the issue type, then describe what went wrong and attach any supporting files
        your finance or compliance team should review.
      </p>
      <form className="mt-4 space-y-4" onSubmit={handleSubmit}>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label className="text-sm text-muted-foreground">Category</label>
            <Select
              value={category}
              onValueChange={(value) => setCategory(value as TicketCategory)}
              disabled={isSubmitting}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORY_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <label className="text-sm text-muted-foreground">Priority</label>
            <Select
              value={priority}
              onValueChange={(value) =>
                setPriority(value as (typeof PRIORITY_OPTIONS)[number]['value'])
              }
              disabled={isSubmitting}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORITY_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {(isLoadingInvoiceOptions || invoiceOptionsError || invoiceOptions.length > 0) && (
          <div className="space-y-2">
            <label className="text-sm text-muted-foreground">
              Linked invoices <span className="text-xs">(optional)</span>
            </label>
            {invoiceOptionsError && (
              <p className="text-xs text-destructive">{invoiceOptionsError}</p>
            )}
            <MultiSelectDropdown
              disabled={isSubmitting || isLoadingInvoiceOptions}
              emptyText={
                isLoadingInvoiceOptions ? 'Loading invoice options...' : 'No invoices available.'
              }
              noun="invoice"
              options={invoiceDropdownOptions}
              placeholder="No invoices selected"
              searchPlaceholder="Search invoices..."
              selectedValues={selectedInvoiceIds}
              onChange={setSelectedInvoiceIds}
            />
            {invoiceContextLabel &&
              !invoiceOptions.some((inv) => selectedInvoiceIds.includes(inv.invoice_id)) && (
                <p className="text-xs text-muted-foreground">
                  Current context: {invoiceContextLabel}
                </p>
              )}
          </div>
        )}

        {(isLoadingComplianceDocumentOptions ||
          complianceDocumentOptionsError ||
          complianceDocumentOptions.length > 0 ||
          linkedComplianceDocumentId) && (
          <div className="space-y-2">
            <label className="text-sm text-muted-foreground">
              Linked compliance documents <span className="text-xs">(optional)</span>
            </label>
            {complianceDocumentOptionsError && (
              <p className="text-xs text-destructive">{complianceDocumentOptionsError}</p>
            )}
            <MultiSelectDropdown
              disabled={isSubmitting || isLoadingComplianceDocumentOptions}
              emptyText={
                isLoadingComplianceDocumentOptions
                  ? 'Loading compliance documents...'
                  : 'No compliance documents available.'
              }
              noun="compliance document"
              options={complianceDropdownOptions}
              placeholder="No compliance documents selected"
              searchPlaceholder="Search compliance documents..."
              selectedValues={selectedComplianceLinks}
              onChange={setSelectedComplianceLinks}
            />
            {complianceDocumentContextLabel &&
              !complianceDocumentOptions.some((document) =>
                resolvedComplianceLinks.some(([documentId]) => document.document_id === documentId)
              ) && (
                <p className="text-xs text-muted-foreground">
                  Current context: {complianceDocumentContextLabel}
                </p>
              )}
          </div>
        )}

        <div className="space-y-2">
          <label className="text-sm text-muted-foreground" htmlFor="vendor-ticket-subject">
            Describe the issue
          </label>
          <Textarea
            id="vendor-ticket-subject"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            disabled={isSubmitting}
            maxLength={500}
            placeholder="Explain what happened, what you expected, and include any PO, invoice, compliance document, or payment details that will help the team investigate."
            className="min-h-28 resize-y"
          />
          <p className="text-xs text-muted-foreground">{subject.trim().length}/500 characters</p>
        </div>

        <div className="space-y-3 rounded-xl border border-dashed border-border bg-muted/20 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <label className="text-sm font-medium text-foreground" htmlFor="vendor-ticket-files">
                Attach files
              </label>
              <p className="mt-1 text-sm text-muted-foreground">
                Add screenshots, invoice copies, compliance files, timesheets, or PO backup. Up to
                5 files, 6 MB each.
              </p>
            </div>
            {attachments.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {attachmentSummary.toFixed(2)} MB selected
              </p>
            )}
          </div>
          <input
            id="vendor-ticket-files"
            ref={fileInputRef}
            type="file"
            multiple
            disabled={isSubmitting}
            onChange={(event) => {
              const selectedFiles = Array.from(event.target.files ?? []);
              setAttachments((currentFiles) => {
                const deduped = new Map<string, File>();
                [...currentFiles, ...selectedFiles].forEach((file) => {
                  deduped.set(`${file.name}-${file.size}-${file.lastModified}`, file);
                });
                return Array.from(deduped.values()).slice(0, 5);
              });
            }}
            className="block w-full text-sm text-muted-foreground file:mr-4 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:text-sm file:font-medium file:text-primary-foreground hover:file:bg-primary/90"
          />
          {attachments.length > 0 && (
            <div className="space-y-2">
              {attachments.map((file) => (
                <div
                  key={`${file.name}-${file.size}-${file.lastModified}`}
                  className="flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{file.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {(file.size / (1024 * 1024)).toFixed(2)} MB
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                    onClick={() =>
                      setAttachments((currentFiles) =>
                        currentFiles.filter(
                          (currentFile) =>
                            `${currentFile.name}-${currentFile.size}-${currentFile.lastModified}` !==
                            `${file.name}-${file.size}-${file.lastModified}`
                        )
                      )
                    }
                    aria-label={`Remove ${file.name}`}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="flex items-center justify-end gap-3">
          <Button type="submit" disabled={!canSubmit}>
            {isSubmitting ? 'Creating...' : 'Create ticket'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function MultiSelectDropdown({
  disabled,
  emptyText,
  noun,
  options,
  placeholder,
  searchPlaceholder,
  selectedValues,
  onChange,
}: {
  disabled?: boolean;
  emptyText: string;
  noun: string;
  options: MultiSelectOption[];
  placeholder: string;
  searchPlaceholder: string;
  selectedValues: string[];
  onChange: (values: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const selectedOptions = options.filter((option) => selectedValues.includes(option.value));
  const normalizedQuery = query.trim().toLowerCase();
  const visibleOptions = normalizedQuery
    ? options.filter((option) =>
        `${option.label} ${option.description ?? ''}`.toLowerCase().includes(normalizedQuery)
      )
    : options;
  const selectedSummary =
    selectedOptions.length === 0
      ? placeholder
      : selectedOptions.length === 1
        ? selectedOptions[0].label
        : `${selectedOptions.length} ${noun}${selectedOptions.length === 1 ? '' : 's'} selected`;

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        className="h-10 w-full justify-between px-3 font-normal"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span
          className={cn(
            'min-w-0 truncate text-left',
            selectedOptions.length === 0 && 'text-muted-foreground'
          )}
        >
          {selectedSummary}
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </Button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-full overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md">
          <div className="border-b p-2">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={searchPlaceholder}
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30"
            />
          </div>
          <div
            className="max-h-64 overflow-y-auto p-1"
            onWheelCapture={(event) => event.stopPropagation()}
          >
            {visibleOptions.length === 0 && (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">{emptyText}</p>
            )}
            {visibleOptions.map((option) => {
              const checked = selectedValues.includes(option.value);
              return (
                <div
                  key={option.value}
                  role="option"
                  aria-selected={checked}
                  tabIndex={0}
                  className="flex cursor-pointer items-start gap-3 rounded-sm px-2 py-2 text-sm outline-none hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground"
                  onClick={() => onChange(toggleSelection(selectedValues, option.value, !checked))}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onChange(toggleSelection(selectedValues, option.value, !checked));
                    }
                  }}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                      checked
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-input bg-background text-transparent'
                    )}
                  >
                    <Check className="h-3 w-3" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-foreground">
                      {option.label}
                    </span>
                    {option.description && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {option.description}
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
          {selectedValues.length > 0 && (
            <div className="border-t p-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-center"
                onClick={() => onChange([])}
              >
                Clear selected
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function buildComplianceLinkValue(documentId?: string | null, versionId?: string | null) {
  if (!documentId) return '';
  return `${documentId}:${versionId ?? ''}`;
}

function parseComplianceLinkValue(value: string): [string | null, string | null] {
  if (!value) return [null, null];
  const [documentId, versionId] = value.split(':');
  return [documentId || null, versionId || null];
}

function toggleSelection(current: string[], value: string, checked: boolean) {
  if (checked) {
    return current.includes(value) ? current : [...current, value];
  }
  return current.filter((item) => item !== value);
}

function includeContextOption(
  options: MultiSelectOption[],
  contextValue?: string | null,
  contextLabel?: string | null
) {
  if (!contextValue || !contextLabel || options.some((option) => option.value === contextValue)) {
    return options;
  }
  return [{ value: contextValue, label: contextLabel }, ...options];
}

function formatStatus(status: string) {
  return status
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
