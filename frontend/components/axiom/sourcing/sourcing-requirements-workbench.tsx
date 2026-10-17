'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { PaginationFooter } from '@/components/common/PaginationFooter';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useJobDivaRequirements } from '@/features/jobdiva/axiom/hooks/use-jobdiva-requirements';
import { useSyncJobDivaRequirements } from '@/features/jobdiva/axiom/hooks/use-sync-jobdiva-requirements';
import {
  type JobRequirementItem,
  type JobRequirementListResponse,
  type JobRequirementStatus,
  type SyncRegionArg,
} from '@/features/jobdiva/axiom/types';
import { requirementStatusChip, type RequirementStatus } from '@/lib/sourcing/mock';

const STATUS_OPTIONS: { value: JobRequirementStatus | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'UNDERFILLED', label: 'Underfilled' },
  { value: 'SOURCING', label: 'Sourcing' },
  { value: 'OPEN', label: 'Open' },
  { value: 'FILLED', label: 'Filled' },
  { value: 'CLOSED', label: 'Closed' },
];

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

/** Inline fill readout — count and bar share one line so rows stay short. */
function FillBar({ fills, openings }: { fills: number | null; openings: number | null }) {
  const o = openings ?? 0;
  const f = fills ?? 0;
  const pct = o > 0 ? Math.min(100, Math.round((f / o) * 100)) : 0;
  const bar = pct >= 100 ? 'bg-emerald-500' : pct > 0 ? 'bg-amber-500' : 'bg-red-500';
  return (
    <div className="flex items-center gap-2 whitespace-nowrap">
      <span className="text-sm font-semibold tabular-nums text-foreground">
        {f}/{o}
      </span>
      <div className="h-1 w-14 overflow-hidden bg-muted">
        <div className={`h-full ${bar}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** One-line KPI cell — label and value inline, never a boxed panel. */
function Stat({ label, value, accent }: { label: string; value: string | number; accent?: string }) {
  return (
    <div className="flex items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0">
      <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </span>
      <span className={`text-sm font-bold tabular-nums ${accent ?? 'text-foreground'}`}>
        {value}
      </span>
    </div>
  );
}

function RegionBadge({ region }: { region: string }) {
  return (
    <span className="inline-block bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
      {region}
    </span>
  );
}

interface Props {
  initialData?: JobRequirementListResponse;
  initialError?: string | null;
}

export function SourcingRequirementsWorkbench({ initialData, initialError }: Props) {
  // The region selector both filters the table AND is the sync target.
  const [region, setRegion] = useState<SyncRegionArg>('ALL');
  const [status, setStatus] = useState<JobRequirementStatus | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState(1);

  const { data, isFetching, error } = useJobDivaRequirements(initialData);
  const syncMutation = useSyncJobDivaRequirements();

  const all: JobRequirementItem[] = useMemo(() => data?.requirements ?? [], [data]);
  const loadError = initialError || (error instanceof Error ? error.message : null);

  // Facet filter (region + status) — drives the headline stat cards.
  const faceted = useMemo(() => {
    return all.filter((r) => {
      if (region !== 'ALL' && r.region !== region) return false;
      if (status !== 'ALL' && r.status !== status) return false;
      return true;
    });
  }, [all, region, status]);

  // Add free-text search — drives the table + pagination.
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return faceted;
    return faceted.filter((r) => {
      const haystack = [
        r.title,
        r.client,
        r.division,
        r.location,
        r.jobdiva_no,
        r.job_id,
        ...r.skills,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [faceted, search]);

  const stats = useMemo(() => {
    let openings = 0;
    let fills = 0;
    let underfilled = 0;
    for (const r of faceted) {
      openings += r.openings ?? 0;
      fills += r.fills ?? 0;
      if (r.status === 'UNDERFILLED') underfilled += 1;
    }
    return { total: faceted.length, openings, fills, underfilled };
  }, [faceted]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pageEnd = Math.min(pageStart + pageSize, filtered.length);
  const paginated = filtered.slice(pageStart, pageEnd);

  const [mounted, setMounted] = useState(false);

  // Reset to first page whenever filters change.
  useEffect(() => {
    setPage(1);
  }, [region, status, search, pageSize]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isFiltered = region !== 'ALL' || status !== 'ALL' || search.trim() !== '';

  return (
    <div className="space-y-3">
      {/* Summary strip — one line, label + value inline, hairline-divided */}
      <div className="flex flex-wrap items-stretch border border-border bg-card">
        <Stat label="Requirements" value={stats.total} />
        <Stat label="Total openings" value={stats.openings} />
        <Stat label="Total filled" value={stats.fills} />
        <Stat
          label="Underfilled"
          value={stats.underfilled}
          accent={stats.underfilled > 0 ? 'text-red-600' : 'text-foreground'}
        />
      </div>

      {/* Controls: search + status filter (left) · count + region + sync (right) */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search title, client, skill, JD#..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          {mounted ? (
            <Select value={status} onValueChange={(v) => setStatus(v as JobRequirementStatus | 'ALL')}>
              <SelectTrigger className="w-full sm:w-48" aria-label="Filter by status">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <div className="h-9 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm sm:w-48" />
          )}
        </div>

        <div className="flex items-center gap-3">
          {isFiltered ? (
            <span className="whitespace-nowrap text-sm text-muted-foreground">
              {filtered.length} of {all.length} requirements
            </span>
          ) : null}
          {isFetching ? (
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner className="size-3.5" /> Refreshing…
            </span>
          ) : null}
          {mounted ? (
            <Select value={region} onValueChange={(v) => setRegion(v as SyncRegionArg)}>
              <SelectTrigger className="w-[130px]" aria-label="Region (filter and sync target)">
                <SelectValue placeholder="Region" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All regions</SelectItem>
                <SelectItem value="USA">USA</SelectItem>
                <SelectItem value="INDIA">India</SelectItem>
              </SelectContent>
            </Select>
          ) : (
            <div className="h-9 w-[130px] rounded-md border border-input bg-transparent px-3 py-2 text-sm" />
          )}
          <Button
            onClick={() => syncMutation.mutate(region)}
            disabled={syncMutation.isPending}
            className="min-w-[150px]"
          >
            {syncMutation.isPending ? (
              <span className="inline-flex items-center gap-2">
                <Spinner className="size-4" /> Syncing…
              </span>
            ) : region === 'ALL' ? (
              'Sync all regions'
            ) : (
              `Sync ${region === 'USA' ? 'USA' : 'India'}`
            )}
          </Button>
        </div>
      </div>

      {loadError ? (
        <Card className="border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          {loadError}
        </Card>
      ) : null}

      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2">Requirement</th>
                <th className="px-3 py-2">Client</th>
                <th className="px-3 py-2">JD #</th>
                <th className="px-3 py-2">Region</th>
                <th className="px-3 py-2">Location</th>
                <th className="px-3 py-2">Fills</th>
                <th className="px-3 py-2 text-right">Subm</th>
                <th className="px-3 py-2 text-right">Intv</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Age</th>
              </tr>
            </thead>
            <tbody>
              {paginated.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-3 py-8 text-center text-muted-foreground">
                    {all.length === 0
                      ? 'No job requirements synced yet. Choose a region and click “Sync”.'
                      : 'No requirements match your search or filters.'}
                  </td>
                </tr>
              ) : (
                paginated.map((r) => {
                  const chip = requirementStatusChip(r.status as RequirementStatus);
                  return (
                    <tr
                      key={r.requirement_id}
                      className="border-b border-border/50 transition-colors last:border-0 hover:bg-muted/30"
                    >
                      <td className="max-w-[24rem] px-3 py-2">
                        <Link
                          href={`/axiom/sourcing/requirements/${r.requirement_id}`}
                          className="block truncate font-semibold text-foreground transition-colors hover:text-primary hover:underline"
                          title={r.title ?? undefined}
                        >
                          {r.title ?? 'Untitled requirement'}
                        </Link>
                      </td>
                      <td
                        className="max-w-[14rem] truncate px-3 py-2 text-muted-foreground"
                        title={[r.client, r.division].filter(Boolean).join(' · ') || undefined}
                      >
                        {r.client ?? '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-muted-foreground">
                        {r.jobdiva_no ?? '—'}
                      </td>
                      <td className="px-3 py-2">
                        <RegionBadge region={r.region} />
                      </td>
                      <td className="max-w-[12rem] truncate px-3 py-2 text-muted-foreground">
                        {r.location ?? '—'}
                      </td>
                      <td className="px-3 py-2">
                        <FillBar fills={r.fills} openings={r.openings} />
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-foreground">
                        {r.submitted}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-foreground">
                        {r.interviewing}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span className={chip.className}>{chip.label}</span>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                        {r.age_days === null ? '—' : `${r.age_days}d`}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {filtered.length > 0 ? (
        <PaginationFooter
          page={safePage}
          totalPages={totalPages}
          pageSize={pageSize}
          totalCount={filtered.length}
          rangeStart={pageStart + 1}
          rangeEnd={pageEnd}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          itemLabel="requirement"
        />
      ) : null}
    </div>
  );
}
