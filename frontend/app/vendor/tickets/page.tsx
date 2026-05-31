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
    <div className="space-y-6">
      <section>
        <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">Vendor Support</p>
        <div className="mt-2 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h1 className="text-3xl font-semibold text-foreground">Tickets</h1>
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
              Track existing conversations first, then open a new support request when you need
              help with missing PO lines, mismatches, payment queries, or invoice status questions.
            </p>
          </div>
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
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-foreground">Your tickets</h2>
            <p className="text-sm text-muted-foreground">
              Review active threads and reopen the create form only when you need to raise a new issue.
            </p>
          </div>
        </div>
        <VendorTicketList />
      </section>
    </div>
  );
}
