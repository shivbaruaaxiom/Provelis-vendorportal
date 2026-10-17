'use client';

import { withBasePath } from '@/lib/base-path';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { VendorTicketCreateForm, type InvoiceOption } from '@/components/tickets/vendor-ticket-create-form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import type { ComplianceDocument } from '@/features/compliance/vendor/types';
import type { TicketCategory } from '@/lib/tickets';

interface VendorTicketCreateDialogProps {
  initialSubject?: string;
  initialCategory?: TicketCategory;
  linkedInvoiceId?: string | null;
  invoiceContextLabel?: string | null;
  linkedComplianceDocumentId?: string | null;
  linkedComplianceDocumentVersionId?: string | null;
  complianceDocumentContextLabel?: string | null;
  initialOpen?: boolean;
}

export function VendorTicketCreateDialog({
  initialSubject = '',
  initialCategory = 'INVOICE_SUBMISSION_HELP',
  linkedInvoiceId = null,
  invoiceContextLabel = null,
  linkedComplianceDocumentId = null,
  linkedComplianceDocumentVersionId = null,
  complianceDocumentContextLabel = null,
  initialOpen = false,
}: VendorTicketCreateDialogProps) {
  const [open, setOpen] = useState(initialOpen);
  const shouldLoadInvoices = open || Boolean(linkedInvoiceId);
  const shouldLoadComplianceDocuments = open || Boolean(linkedComplianceDocumentId);
  const {
    data: invoiceOptions = [],
    error: invoiceOptionsError,
    isLoading: isLoadingInvoiceOptions,
  } = useQuery({
    queryKey: ['vendor', 'invoice-options'],
    queryFn: async () => {
      const response = await fetch(withBasePath('/api/vendor/invoices'), {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      const payload = (await response.json().catch(() => null)) as
        | { invoices?: InvoiceOption[]; detail?: string }
        | null;
      if (!response.ok) {
        throw new Error(
          payload?.detail || 'Failed to load invoice options.'
        );
      }
      return payload?.invoices ?? [];
    },
    enabled: shouldLoadInvoices,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const {
    data: complianceDocumentOptions = [],
    error: complianceDocumentOptionsError,
    isLoading: isLoadingComplianceDocumentOptions,
  } = useQuery({
    queryKey: ['vendor', 'compliance-document-options'],
    queryFn: async () => {
      const response = await fetch(withBasePath('/api/vendor/compliance-documents'), {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      const payload = (await response.json().catch(() => null)) as
        | { documents?: ComplianceDocument[]; detail?: string }
        | null;
      if (!response.ok) {
        throw new Error(payload?.detail || 'Failed to load compliance documents.');
      }
      return payload?.documents ?? [];
    },
    enabled: shouldLoadComplianceDocuments,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="gap-2">
          <Plus className="h-4 w-4" />
          Raise new ticket
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto p-0 sm:max-w-4xl">
        <div className="sr-only">
          <DialogTitle>Raise new ticket</DialogTitle>
          <DialogDescription>
            Describe the issue, optionally link an invoice or compliance document, and attach supporting files.
          </DialogDescription>
        </div>
        <VendorTicketCreateForm
          initialCategory={initialCategory}
          initialSubject={initialSubject}
          linkedInvoiceId={linkedInvoiceId}
          invoiceContextLabel={invoiceContextLabel}
          invoiceOptions={invoiceOptions}
          invoiceOptionsError={
            invoiceOptionsError instanceof Error ? invoiceOptionsError.message : null
          }
          isLoadingInvoiceOptions={isLoadingInvoiceOptions}
          linkedComplianceDocumentId={linkedComplianceDocumentId}
          linkedComplianceDocumentVersionId={linkedComplianceDocumentVersionId}
          complianceDocumentContextLabel={complianceDocumentContextLabel}
          complianceDocumentOptions={complianceDocumentOptions}
          complianceDocumentOptionsError={
            complianceDocumentOptionsError instanceof Error
              ? complianceDocumentOptionsError.message
              : null
          }
          isLoadingComplianceDocumentOptions={isLoadingComplianceDocumentOptions}
          onCreated={() => setOpen(false)}
          className="border-0 shadow-none"
        />
      </DialogContent>
    </Dialog>
  );
}
