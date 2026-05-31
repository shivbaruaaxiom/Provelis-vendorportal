'use client';

import { Card } from '@/components/ui/card';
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
    isFetching,
  } = useVendorInvoices(initialError ? undefined : initialInvoices);
  const invoices = data ?? initialInvoices ?? [];
  const errorMessage = getErrorMessage(error) ?? (isFetchedAfterMount ? null : initialError);
  const isInitialLoading = isPending && invoices.length === 0;

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">
            Vendor Tracking
          </p>
          <h1 className="mt-1 text-3xl font-semibold text-foreground">Invoice status</h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Track every submitted invoice from intake to validation, approval, and payment release.
          </p>
        </div>
        {isFetching ? (
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
            Refreshing
          </p>
        ) : null}
      </section>

      {isInitialLoading && (
        <Card className="p-6 text-sm text-muted-foreground">Loading invoice statuses...</Card>
      )}

      {!isInitialLoading && errorMessage && (
        <Card className="p-6 text-sm text-destructive">{errorMessage}</Card>
      )}

      {!isInitialLoading && !errorMessage && invoices.length === 0 && (
        <Card className="p-8 text-center">
          <p className="text-sm font-medium text-foreground">No invoices yet</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Submitted invoices will appear here once you send them in.
          </p>
        </Card>
      )}

      {!isInitialLoading && !errorMessage && invoices.length > 0 && (
        <VendorInvoiceStatusList invoices={invoices} />
      )}
    </div>
  );
}
