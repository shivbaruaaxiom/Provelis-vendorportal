'use client';

import { useMemo, useState } from 'react';
import { BriefcaseBusiness, Search, UserRound, X } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAxiomVendorWorkers } from '@/features/vendors/axiom/hooks/use-axiom-vendor-workers';
import { type AxiomVendorDetail, type AxiomVendorWorkerSummary } from '@/features/vendors/axiom/types';
import { formatMoney } from '@/lib/vendor-workspace-shared';

interface AxiomVendorWorkersProps {
  vendor: AxiomVendorDetail;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : null;
}

function getWorkerSearchText(worker: AxiomVendorWorkerSummary) {
  return [
    worker.display_name,
    worker.external_worker_id,
    worker.qb_item_id,
    worker.qb_item_name,
    worker.currency_code,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function AxiomVendorWorkers({ vendor }: AxiomVendorWorkersProps) {
  const [query, setQuery] = useState('');
  const {
    data: workers = [],
    error,
    isPending,
    isFetching,
  } = useAxiomVendorWorkers(vendor.vendor_id);
  const errorMessage = getErrorMessage(error);
  const isInitialLoading = isPending && workers.length === 0;

  const visibleWorkers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return workers;
    return workers.filter((worker) => getWorkerSearchText(worker).includes(q));
  }, [workers, query]);

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-4 border-b p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <BriefcaseBusiness className="size-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-foreground">Workers</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {isInitialLoading
                ? 'Loading worker assignments...'
                : `${workers.length} worker${workers.length === 1 ? '' : 's'} associated with this vendor.`}
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {isFetching && !isInitialLoading ? (
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
              Refreshing
            </p>
          ) : null}
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search workers..."
              className="pl-9 pr-9"
              aria-label="Search vendor workers"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 rounded-md p-1 text-muted-foreground transition-colors -translate-y-1/2 hover:bg-muted hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="size-4" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {isInitialLoading ? (
        <div className="p-6 text-sm text-muted-foreground">Loading workers...</div>
      ) : errorMessage ? (
        <div className="p-6 text-sm text-destructive">{errorMessage}</div>
      ) : workers.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 p-10 text-center">
          <div className="flex size-12 items-center justify-center rounded-md bg-muted text-muted-foreground">
            <UserRound className="size-6" />
          </div>
          <div>
            <p className="text-sm font-medium text-foreground">No workers found</p>
            <p className="mt-1 text-sm text-muted-foreground">
              This vendor does not have any workers linked yet.
            </p>
          </div>
        </div>
      ) : visibleWorkers.length === 0 ? (
        <div className="p-6 text-sm text-muted-foreground">No workers match this search.</div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Worker</TableHead>
                <TableHead>External ID</TableHead>
                <TableHead>QB Item</TableHead>
                <TableHead className="text-right">Pay Rate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleWorkers.map((worker) => (
                <TableRow key={worker.worker_id}>
                  <TableCell>
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">{worker.display_name}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {worker.currency_code ?? vendor.currency_code ?? 'USD'}
                      </p>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {worker.external_worker_id ?? 'N/A'}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {worker.qb_item_id ? (
                      <span>
                        {worker.qb_item_name ?? 'QB Item'} {worker.qb_item_id}
                      </span>
                    ) : (
                      'Not linked'
                    )}
                  </TableCell>
                  <TableCell className="text-right text-sm">
                    {worker.default_pay_rate === null || worker.default_pay_rate === undefined ? (
                      <span className="text-muted-foreground">N/A</span>
                    ) : (
                      <>
                        {formatMoney(worker.default_pay_rate)}
                        <span className="text-muted-foreground"> /hr</span>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Card>
  );
}
