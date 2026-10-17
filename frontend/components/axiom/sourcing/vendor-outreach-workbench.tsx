'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, RefreshCw, Search } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useVendorOutreachLog } from '@/features/sourcing/axiom/hooks/use-vendor-outreach-log';
import { usePollVendorReplies } from '@/features/sourcing/axiom/hooks/use-poll-replies';
import {
  type OutreachLogItem,
  type OutreachLogResponse,
  type OutreachStatus,
} from '@/features/sourcing/axiom/types';

const STATUS_CHIP: Record<OutreachStatus, string> = {
  SENT: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  SKIPPED: 'border-amber-200 bg-amber-50 text-amber-700',
  FAILED: 'border-red-200 bg-red-50 text-red-700',
};

const STATUS_LABEL: Record<OutreachStatus, string> = {
  SENT: 'Sent',
  SKIPPED: 'Skipped',
  FAILED: 'Failed',
};

function StatusChip({ status }: { status: OutreachStatus }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap border px-2 py-0.5 text-[11px] font-medium ${STATUS_CHIP[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

function fmtDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

/** One-line KPI cell — label and value inline, never a boxed panel. */
function Stat({ label, value, accent }: { label: string; value: number; accent?: string }) {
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

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_1fr] gap-3 py-1.5">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <div className="text-sm text-foreground">{children}</div>
    </div>
  );
}

function OutreachDetailModal({
  item,
  open,
  onOpenChange,
}: {
  item: OutreachLogItem | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  if (!item) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {item.vendor_name}
            <StatusChip status={item.status} />
          </DialogTitle>
        </DialogHeader>

        <div className="divide-y divide-border/60">
          <DetailRow label="Recipient">{item.recipient_email ?? '—'}</DetailRow>
          <DetailRow label="Requirement">
            {item.requirement_id ? (
              <Link
                href={`/axiom/sourcing/requirements/${item.requirement_id}`}
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                {item.job_title ?? 'Untitled job'}
                <ArrowUpRight className="size-3.5" />
              </Link>
            ) : (
              item.job_title ?? 'Ad-hoc JD'
            )}
            {item.region ? (
              <span className="ml-1.5 inline-block bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                {item.region}
              </span>
            ) : null}
          </DetailRow>
          <DetailRow label="Subject">{item.subject ?? '—'}</DetailRow>
          <DetailRow label="Sent at">{fmtDateTime(item.sent_at ?? item.created_at)}</DetailRow>
          {item.replied_at ? (
            <DetailRow label="Replied">
              <span className="text-emerald-600">{fmtDateTime(item.replied_at)}</span>
            </DetailRow>
          ) : null}
          {item.match_score !== null ? (
            <DetailRow label="Match score">
              <span className="tabular-nums">{item.match_score}</span>
            </DetailRow>
          ) : null}
          {item.matched_terms && item.matched_terms.length > 0 ? (
            <DetailRow label="Matched on">
              <div className="flex flex-wrap gap-1">
                {item.matched_terms.map((t) => (
                  <span key={t} className="inline-block bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {t}
                  </span>
                ))}
              </div>
            </DetailRow>
          ) : null}
          {item.status === 'FAILED' && item.error_message ? (
            <DetailRow label="Error">
              <span className="text-red-600">{item.error_message}</span>
            </DetailRow>
          ) : null}
          {item.jd_excerpt ? (
            <DetailRow label="Role summary">
              <div className="whitespace-pre-wrap rounded border border-border bg-muted/30 p-2 text-xs text-muted-foreground">
                {item.jd_excerpt}
              </div>
            </DetailRow>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function VendorOutreachWorkbench({ initialData }: { initialData?: OutreachLogResponse }) {
  const { data, isFetching } = useVendorOutreachLog(initialData);
  const poll = usePollVendorReplies();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<OutreachStatus | 'ALL'>('ALL');
  const [selected, setSelected] = useState<OutreachLogItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const items: OutreachLogItem[] = data?.items ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (status !== 'ALL' && it.status !== status) return false;
      if (!q) return true;
      return [it.vendor_name, it.recipient_email, it.job_title, it.subject]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [items, search, status]);

  function openDetail(it: OutreachLogItem) {
    setSelected(it);
    setModalOpen(true);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-stretch border border-border bg-card">
        <Stat label="Emails sent" value={data?.sent ?? 0} accent="text-emerald-600" />
        <Stat label="Vendors contacted" value={data?.vendors_contacted ?? 0} />
        <Stat label="Skipped (no email)" value={data?.skipped ?? 0} accent={(data?.skipped ?? 0) > 0 ? 'text-amber-600' : 'text-foreground'} />
        <Stat label="Failed" value={data?.failed ?? 0} accent={(data?.failed ?? 0) > 0 ? 'text-red-600' : 'text-foreground'} />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search vendor, email, job..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={status} onValueChange={(v) => setStatus(v as OutreachStatus | 'ALL')}>
            <SelectTrigger className="w-full sm:w-40" aria-label="Filter by status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All statuses</SelectItem>
              <SelectItem value="SENT">Sent</SelectItem>
              <SelectItem value="SKIPPED">Skipped</SelectItem>
              <SelectItem value="FAILED">Failed</SelectItem>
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
              `${filtered.length} shown`
            )}
          </span>
          <Button variant="outline" onClick={() => poll.mutate()} disabled={poll.isPending}>
            {poll.isPending ? (
              <span className="inline-flex items-center gap-2">
                <Spinner className="size-4" /> Checking…
              </span>
            ) : (
              <span className="inline-flex items-center gap-2">
                <RefreshCw className="size-4" /> Check for replies
              </span>
            )}
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2">Vendor</th>
                <th className="px-3 py-2">Requirement</th>
                <th className="px-3 py-2">Region</th>
                <th className="px-3 py-2">Recipient</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Sent</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
                    {items.length === 0
                      ? 'No outreach sent yet. Open a job and use “Find & email vendors”.'
                      : 'No outreach matches your search or filter.'}
                  </td>
                </tr>
              ) : (
                filtered.map((it) => (
                  <tr
                    key={it.outreach_id}
                    onClick={() => openDetail(it)}
                    className="cursor-pointer border-b border-border/50 transition-colors last:border-0 hover:bg-muted/30"
                  >
                    <td className="max-w-[16rem] truncate px-3 py-2 font-semibold text-foreground">
                      {it.vendor_name}
                    </td>
                    <td
                      className="max-w-[18rem] truncate px-3 py-2 text-foreground"
                      title={it.job_title ?? undefined}
                    >
                      {it.job_title ?? 'Ad-hoc JD'}
                    </td>
                    <td className="px-3 py-2">
                      {it.region ? (
                        <span className="inline-block bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                          {it.region}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td
                      className="max-w-[14rem] truncate px-3 py-2 text-muted-foreground"
                      title={it.recipient_email ?? undefined}
                    >
                      {it.recipient_email ?? '—'}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <StatusChip status={it.status} />
                        {it.replied_at ? (
                          <span className="inline-flex items-center border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            Replied
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">
                      {fmtDateTime(it.sent_at ?? it.created_at)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <OutreachDetailModal item={selected} open={modalOpen} onOpenChange={setModalOpen} />
    </div>
  );
}
