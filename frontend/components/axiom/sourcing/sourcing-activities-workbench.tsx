'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { RefreshCw, Search } from 'lucide-react';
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
import { useJobDivaActivities } from '@/features/jobdiva/axiom/hooks/use-jobdiva-activities';
import { useSyncJobDivaActivities } from '@/features/jobdiva/axiom/hooks/use-sync-activities';
import {
  type ActivityListItem,
  type ActivityListResponse,
  type PipelineStage,
  type SyncRegionArg,
} from '@/features/jobdiva/axiom/types';
import { STAGE_CHIP_CLASS, STAGE_LABEL, STAGE_ORDER } from '@/lib/sourcing/stages';

const PAGE_SIZE_OPTIONS = [25, 50, 100, 200] as const;

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

function StageChip({ stage }: { stage: PipelineStage }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap border px-2 py-0.5 text-[11px] font-medium ${STAGE_CHIP_CLASS[stage]}`}
    >
      {STAGE_LABEL[stage]}
    </span>
  );
}

interface Props {
  initialData?: ActivityListResponse;
  initialError?: string | null;
}

export function SourcingActivitiesWorkbench({ initialData, initialError }: Props) {
  const [region, setRegion] = useState<'ALL' | 'USA' | 'INDIA'>('ALL');
  const [stage, setStage] = useState<PipelineStage | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const [pageSize, setPageSize] = useState<number>(50);
  const [page, setPage] = useState(1);

  const { data, isFetching, error } = useJobDivaActivities(initialData);
  const syncMut = useSyncJobDivaActivities();
  const all: ActivityListItem[] = useMemo(() => data?.activities ?? [], [data]);
  const loadError = initialError || (error instanceof Error ? error.message : null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((a) => {
      if (region !== 'ALL' && a.region !== region) return false;
      if (stage !== 'ALL' && a.stage !== stage) return false;
      if (!q) return true;
      const haystack = [
        a.candidate_name,
        a.candidate_email,
        a.job_title,
        a.job_reference_number,
        a.company_name,
        a.recruiter_name,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [all, region, stage, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pageEnd = Math.min(pageStart + pageSize, filtered.length);
  const paginated = filtered.slice(pageStart, pageEnd);

  useEffect(() => {
    setPage(1);
  }, [region, stage, search, pageSize]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const stageCounts = data?.stage_counts ?? [];
  const cappedNote =
    data && data.total > all.length
      ? `Showing the most recent ${all.length.toLocaleString()} of ${data.total.toLocaleString()} activities.`
      : null;

  return (
    <div className="space-y-3">
      {/* Stage summary chips */}
      {stageCounts.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {STAGE_ORDER.filter((s) => stageCounts.some((sc) => sc.stage === s)).map((s) => {
            const sc = stageCounts.find((x) => x.stage === s)!;
            return (
              <span
                key={s}
                className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-xs font-medium ${STAGE_CHIP_CLASS[s]}`}
              >
                {STAGE_LABEL[s]}
                <span className="tabular-nums">{sc.count}</span>
              </span>
            );
          })}
        </div>
      ) : null}

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search candidate, job, recruiter, company..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={stage} onValueChange={(v) => setStage(v as PipelineStage | 'ALL')}>
            <SelectTrigger className="w-full sm:w-44" aria-label="Filter by stage">
              <SelectValue placeholder="Stage" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All stages</SelectItem>
              {STAGE_ORDER.map((s) => (
                <SelectItem key={s} value={s}>
                  {STAGE_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={region} onValueChange={(v) => setRegion(v as 'ALL' | 'USA' | 'INDIA')}>
            <SelectTrigger className="w-full sm:w-32" aria-label="Filter by region">
              <SelectValue placeholder="Region" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All regions</SelectItem>
              <SelectItem value="USA">USA</SelectItem>
              <SelectItem value="INDIA">India</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted-foreground">
            {isFetching ? (
              <span className="inline-flex items-center gap-2">
                <Spinner className="size-3.5" /> Refreshing…
              </span>
            ) : (
              <span>{filtered.length.toLocaleString()} shown</span>
            )}
          </span>
          <Button
            variant="outline"
            onClick={() => syncMut.mutate(region as SyncRegionArg)}
            disabled={syncMut.isPending}
            title="Incrementally sync recent JobDiva pipeline activity for the selected region"
          >
            {syncMut.isPending ? (
              <span className="inline-flex items-center gap-2">
                <Spinner className="size-4" /> Syncing…
              </span>
            ) : (
              <span className="inline-flex items-center gap-2">
                <RefreshCw className="size-4" /> Sync activity
              </span>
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
                <th className="px-3 py-2">Candidate</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Region</th>
                <th className="px-3 py-2">Job</th>
                <th className="px-3 py-2">Client</th>
                <th className="px-3 py-2">JD #</th>
                <th className="px-3 py-2">Stage</th>
                <th className="px-3 py-2">Submitted</th>
                <th className="px-3 py-2">Interview</th>
                <th className="px-3 py-2">Recruiter</th>
              </tr>
            </thead>
            <tbody>
              {paginated.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-3 py-8 text-center text-muted-foreground">
                    {all.length === 0
                      ? 'No activities synced yet. Run the activities sync to populate the feed.'
                      : 'No activities match your search or filters.'}
                  </td>
                </tr>
              ) : (
                paginated.map((a, idx) => (
                  <tr
                    key={a.activity_id ?? `${a.job_id ?? 'x'}-${idx}`}
                    className="border-b border-border/50 transition-colors last:border-0 hover:bg-muted/30"
                  >
                    <td className="max-w-[14rem] truncate px-3 py-2 font-semibold text-foreground">
                      {a.candidate_name ?? 'Unknown candidate'}
                    </td>
                    <td
                      className="max-w-[14rem] truncate px-3 py-2 text-muted-foreground"
                      title={a.candidate_email ?? undefined}
                    >
                      {a.candidate_email ?? '—'}
                    </td>
                    <td className="px-3 py-2">
                      <span className="inline-block bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                        {a.region}
                      </span>
                    </td>
                    <td className="max-w-[18rem] px-3 py-2">
                      {a.requirement_id ? (
                        <Link
                          href={`/axiom/sourcing/requirements/${a.requirement_id}`}
                          className="block truncate font-medium text-foreground transition-colors hover:text-primary hover:underline"
                          title={a.job_title ?? undefined}
                        >
                          {a.job_title ?? 'Untitled job'}
                        </Link>
                      ) : (
                        <span
                          className="block truncate font-medium text-foreground"
                          title={a.job_title ?? undefined}
                        >
                          {a.job_title ?? 'Untitled job'}
                        </span>
                      )}
                    </td>
                    <td
                      className="max-w-[12rem] truncate px-3 py-2 text-muted-foreground"
                      title={a.company_name ?? undefined}
                    >
                      {a.company_name ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-muted-foreground">
                      {a.job_reference_number ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <StageChip stage={a.stage} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-muted-foreground">
                      {fmtDate(a.submittal_date)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-muted-foreground">
                      {fmtDate(a.interview_date)}
                    </td>
                    <td className="max-w-[10rem] truncate px-3 py-2 text-muted-foreground">
                      {a.recruiter_name ?? '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {cappedNote ? <p className="text-xs text-muted-foreground">{cappedNote}</p> : null}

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
          itemLabel="activity"
        />
      ) : null}
    </div>
  );
}
