'use client';

import { VendorInvoiceStatusList } from '@/components/vendor/vendor-invoice-status-list';
import { useVendorInvoices } from '@/features/invoices/vendor/hooks/use-vendor-invoices';
import { type VendorInvoiceStatusItem } from '@/features/invoices/vendor/types';

interface VendorInvoiceStatusPageClientProps {
  initialInvoices?: VendorInvoiceStatusItem[];
  initialError?: string | null;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : null;
}

export function VendorInvoiceStatusPageClient({
  initialInvoices,
  initialError = null,
}: VendorInvoiceStatusPageClientProps) {
  const {
    data,
    error,
    isFetchedAfterMount,
    isPending,
  } = useVendorInvoices(initialError ? undefined : initialInvoices);
  const invoices = data ?? initialInvoices ?? [];
  const errorMessage = getErrorMessage(error) ?? (isFetchedAfterMount ? null : initialError);
  const isInitialLoading = isPending && invoices.length === 0;

  return (
    <div className="space-y-3">
      {isInitialLoading && (
        <p className="border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
          Loading invoice statuses…
        </p>
      )}

      {!isInitialLoading && errorMessage && (
        <p className="border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {errorMessage}
        </p>
      )}

      {!isInitialLoading && !errorMessage && invoices.length === 0 && (
        <p className="border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">No invoices yet.</span> Submitted invoices
          will appear here once you send them in.
        </p>
      )}

      {!isInitialLoading && !errorMessage && invoices.length > 0 && (
        <VendorInvoiceStatusList invoices={invoices} />
      )}
    </div>
  );
}
