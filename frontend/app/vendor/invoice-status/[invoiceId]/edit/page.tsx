import { Card } from '@/components/ui/card';
import { VendorCorrectInvoiceForm } from '@/components/vendor/vendor-correct-invoice-form';
import { loadVendorInvoiceDetail } from '@/lib/vendor-invoices';

interface VendorInvoiceEditPageProps {
  params: Promise<{ invoiceId: string }>;
}

export default async function VendorInvoiceEditPage({
  params,
}: VendorInvoiceEditPageProps) {
  const { invoiceId } = await params;
  const { invoice, error } = await loadVendorInvoiceDetail(invoiceId);

  if (!invoice) {
    return (
      <Card className="p-6 text-sm text-destructive">
        {error || 'Invoice correction is not available.'}
      </Card>
    );
  }

  if (!invoice.can_resubmit) {
    return (
      <Card className="p-6 text-sm text-muted-foreground">
        This invoice is no longer in a correction state. Return to the invoice detail page to view
        its current status.
      </Card>
    );
  }

  return <VendorCorrectInvoiceForm invoice={invoice} />;
}
