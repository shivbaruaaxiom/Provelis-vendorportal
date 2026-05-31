import { VendorInvoiceDetailPageClient } from '@/features/invoices/vendor/components/vendor-invoice-detail-page-client';

interface VendorInvoiceDetailPageProps {
  params: Promise<{ invoiceId: string }>;
}

export default async function VendorInvoiceDetailPage({
  params,
}: VendorInvoiceDetailPageProps) {
  const { invoiceId } = await params;

  return <VendorInvoiceDetailPageClient invoiceId={invoiceId} />;
}
