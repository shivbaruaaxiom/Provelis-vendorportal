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

  return (
    <div className="space-y-6">
      <section className="sticky top-0 z-10 -mx-4 -mt-4 bg-background px-4 pb-4 pt-4 md:-mx-6 md:-mt-6 md:px-6 md:pt-6">
        <p className="text-xs font-medium uppercase tracking-[0.24em] text-muted-foreground">
          Axiom Internal
        </p>
        <div className="mt-2 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <h1 className="text-3xl font-semibold text-foreground">
              Vendor maintenance
            </h1>
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
              Review synced vendor records and start provisioning portal users for billing and
              vendor-admin access.
            </p>
            {isFetching ? (
              <p className="mt-2 text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
                Refreshing
              </p>
            ) : null}
          </div>
          <QuickbooksSyncButton
            endpoint="/api/internal/quickbooks/sync/vendors"
            idleLabel="Sync Vendors"
            loadingLabel="Syncing Vendors..."
            successLabel="Vendor sync completed"
            onSuccess={() => invalidateAxiomVendorList(queryClient)}
          />
        </div>
      </section>

      {isInitialLoading && (
        <Card className="p-6 text-sm text-muted-foreground">Loading vendors...</Card>
      )}

      {!isInitialLoading && errorMessage && (
        <Card className="p-4 text-sm text-destructive">{errorMessage}</Card>
      )}

      {!isInitialLoading && !errorMessage && <VendorTable vendors={vendors} />}
    </div>
  );
}
