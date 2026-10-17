'use client';

import { Card } from '@/components/ui/card';
import { QuickbooksSyncButton } from '@/components/quickbooks/QuickbooksSyncButton';
import VendorTable from '@/app/axiom/vendors/vendor-table';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateAxiomVendorList } from '@/features/vendors/axiom/invalidation';
import { useAxiomVendors } from '@/features/vendors/axiom/hooks/use-axiom-vendors';
import { type AxiomVendorListItem } from '@/features/vendors/axiom/types';

interface AxiomVendorMaintenancePageClientProps {
  initialVendors?: AxiomVendorListItem[];
  initialError?: string | null;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : null;
}

export function AxiomVendorMaintenancePageClient({
  initialVendors,
  initialError = null,
}: AxiomVendorMaintenancePageClientProps) {
  const queryClient = useQueryClient();
  const {
    data,
    error,
    isFetchedAfterMount,
    isPending,
    isFetching,
  } = useAxiomVendors(initialError ? undefined : initialVendors);
  const vendors = data ?? initialVendors ?? [];
  const errorMessage = getErrorMessage(error) ?? (isFetchedAfterMount ? null : initialError);
  const isInitialLoading = isPending && vendors.length === 0;

  const syncButton = (
    <QuickbooksSyncButton
      endpoint="/api/internal/quickbooks/sync/vendors"
      idleLabel="Sync Vendors"
      loadingLabel="Syncing Vendors..."
      successLabel="Vendor sync completed"
      onSuccess={() => invalidateAxiomVendorList(queryClient)}
    />
  );

  if (isInitialLoading) {
    return <Card className="p-6 text-sm text-muted-foreground">Loading vendors...</Card>;
  }

  if (errorMessage) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-end gap-3">
          {isFetching ? <p className="ax-label">Refreshing</p> : null}
          {syncButton}
        </div>
        <Card className="p-4 text-sm text-destructive">{errorMessage}</Card>
      </div>
    );
  }

  return <VendorTable vendors={vendors} toolbarAction={syncButton} />;
}
