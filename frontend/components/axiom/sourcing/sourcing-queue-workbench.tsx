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
import { FindVendorsDialog } from '@/components/axiom/sourcing/find-vendors-dialog';
import { useSourcingQueue } from '@/features/jobdiva/axiom/hooks/use-sourcing-queue';
import {
  type SourcingQueueItem,
  type SourcingQueueResponse,
} from '@/features/jobdiva/axiom/types';

const PAGE_SIZE = 15;

function RoleRow({ role }: { role: SourcingQueueItem }) {
  const sent = role.outreach_count > 0;
  return (
    <tr className="[&_td]:px-3 [&_td]:py-2">
      <td className="max-w-[28rem]">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/axiom/sourcing/requirements/${role.requirement_id}`}
            className="truncate font-semibold text-foreground transition-colors hover:text-primary hover:underline"
            title={role.title ?? undefined}
          >
            {role.title ?? 'Untitled role'}
          </Link>
          <span className="inline-block bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
            {role.region}
          </span>
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground" title={role.reason ?? undefined}>
          {[role.client, role.location].filter(Boolean).join(' · ')}
          {role.reason ? (
            <span className="ml-2 font-medium text-amber-700 dark:text-amber-400">
              ⚠ {role.reason}
            </span>
          ) : null}
        </p>
      </td>
      <td className="whitespace-nowrap text-sm">
        <span className="font-semibold tabular-nums text-foreground">{role.fills ?? 0}</span>
        <span className="text-muted-foreground">/{role.openings ?? 0} filled</span>
      </td>
      <td className="whitespace-nowrap text-sm text-muted-foreground">
        <span className="font-semibold tabular-nums text-foreground">{role.submitted}</span> submitted
        <span className="mx-1.5 text-muted-foreground/40">·</span>
        <span className="font-semibold tabular-nums text-foreground">{role.interviewing}</span> interviewing
      </td>
      <td className="whitespace-nowrap">
        <span
          className={
            sent
              ? 'inline-flex items-center border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-400'
              : 'inline-flex items-center border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400'
          }
        >
          {sent ? `Sent (${role.outreach_count})` : 'Awaiting'}
        </span>
      </td>
      <td className="whitespace-nowrap text-right">
        <div className="flex items-center justify-end gap-2">
          <FindVendorsDialog
            compact
            requirementId={role.requirement_id}
            jobTitle={role.title}
          />
          <Button asChild variant="outline" size="sm" className="h-7 px-2.5 text-xs">
            <Link href={`/axiom/sourcing/requirements/${role.requirement_id}`}>View</Link>
          </Button>
        </div>
      </td>
    </tr>
  );
}

export function SourcingQueueWorkbench({ initialData }: { initialData?: SourcingQueueResponse }) {
  const { data, isFetching } = useSourcingQueue(initialData);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'AWAITING' | 'SENT'>('ALL');
  const [page, setPage] = useState(1);

  const items: SourcingQueueItem[] = data?.items ?? [];
  const summary = data?.summary ?? { total: 0, awaiting_outreach: 0, outreach_sent: 0 };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (filter === 'AWAITING' && it.outreach_count > 0) return false;
      if (filter === 'SENT' && it.outreach_count === 0) return false;
      if (!q) return true;
      return [it.title, it.client, it.location].filter(Boolean).join(' ').toLowerCase().includes(q);
    });
  }, [items, search, filter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pageEnd = Math.min(pageStart + PAGE_SIZE, filtered.length);
  const paginated = filtered.slice(pageStart, pageEnd);

  useEffect(() => {
    setPage(1);
  }, [search, filter]);

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-2 border border-border bg-muted/40 px-3 py-1.5 text-sm">
            <span className="font-semibold tabular-nums text-foreground">{summary.total}</span>
            <span className="text-muted-foreground">underfilled</span>
          </span>
          <span className="inline-flex items-center gap-2 border border-red-200 bg-red-50 px-3 py-1.5 text-sm dark:border-red-800 dark:bg-red-950/40">
            <span className="font-semibold tabular-nums text-red-700 dark:text-red-400">{summary.awaiting_outreach}</span>
            <span className="text-red-700/80 dark:text-red-400/80">awaiting outreach</span>
          </span>
          {isFetching ? (
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner className="size-3.5" /> Refreshing…
            </span>
          ) : null}
        </div>
        <div className="flex flex-1 items-center gap-2 sm:max-w-md">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search role, client, location..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={filter} onValueChange={(v) => setFilter(v as 'ALL' | 'AWAITING' | 'SENT')}>
            <SelectTrigger className="w-40" aria-label="Filter by outreach">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All</SelectItem>
              <SelectItem value="AWAITING">Awaiting outreach</SelectItem>
              <SelectItem value="SENT">Outreach sent</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {paginated.length === 0 ? (
        <Card className="py-12 text-center text-sm text-muted-foreground">
          {items.length === 0
            ? 'No underfilled roles right now.'
            : 'No roles match your search or filter.'}
        </Card>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40">
                <tr className="[&_th]:px-3 [&_th]:py-2 [&_th]:text-left">
                  <th className="ax-label">Role</th>
                  <th className="ax-label">Fill</th>
                  <th className="ax-label">Pipeline</th>
                  <th className="ax-label">Outreach</th>
                  <th className="ax-label text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {paginated.map((role) => (
                  <RoleRow key={role.requirement_id} role={role} />
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {filtered.length > PAGE_SIZE ? (
        <PaginationFooter
          page={safePage}
          totalPages={totalPages}
          pageSize={PAGE_SIZE}
          totalCount={filtered.length}
          rangeStart={pageStart + 1}
          rangeEnd={pageEnd}
          onPageChange={setPage}
          onPageSizeChange={() => {}}
          pageSizeOptions={[PAGE_SIZE]}
          itemLabel="role"
        />
      ) : null}
    </div>
  );
}
