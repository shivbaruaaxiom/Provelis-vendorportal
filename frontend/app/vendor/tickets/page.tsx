import { VendorTicketCreateDialog } from '@/components/tickets/vendor-ticket-create-dialog';
import { VendorTicketList } from '@/components/tickets/vendor-ticket-list';

interface VendorTicketsPageProps {
  searchParams?: Promise<{
    invoiceId?: string;
    invoiceNumber?: string;
    complianceDocumentId?: string;
    complianceDocumentLabel?: string;
    complianceVersionId?: string;
  }>;
}

export default async function VendorTicketsPage({ searchParams }: VendorTicketsPageProps) {
  const params = searchParams ? await searchParams : {};
  const linkedInvoiceId = params.invoiceId ?? null;
  const invoiceNumber = params.invoiceNumber ?? null;
  const linkedComplianceDocumentId = params.complianceDocumentId ?? null;
  const complianceDocumentLabel = params.complianceDocumentLabel ?? null;
  const linkedComplianceDocumentVersionId = params.complianceVersionId ?? null;
  const initialSubject = invoiceNumber
    ? `Invoice status query - ${invoiceNumber}`
    : complianceDocumentLabel
      ? `Compliance document issue - ${complianceDocumentLabel}`
      : '';
  const hasLinkedContext = Boolean(linkedInvoiceId || linkedComplianceDocumentId);

  return (
    <VendorTicketList
      headerAction={
        <VendorTicketCreateDialog
          initialCategory={
            linkedComplianceDocumentId
              ? 'COMPLIANCE_DOCUMENT_ISSUE'
              : linkedInvoiceId
                ? 'INVOICE_STATUS'
                : 'INVOICE_SUBMISSION_HELP'
          }
          initialSubject={initialSubject}
          linkedInvoiceId={linkedInvoiceId}
          invoiceContextLabel={invoiceNumber}
          linkedComplianceDocumentId={linkedComplianceDocumentId}
          linkedComplianceDocumentVersionId={linkedComplianceDocumentVersionId}
          complianceDocumentContextLabel={complianceDocumentLabel}
          initialOpen={hasLinkedContext}
        />
      }
    />
  );
}
