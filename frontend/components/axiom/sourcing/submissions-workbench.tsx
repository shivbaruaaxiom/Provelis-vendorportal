'use client';

import { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { useVendorProfiles } from '@/features/sourcing/axiom/hooks/use-vendor-profiles';
import {
  useCreateSubmission,
  usePushSubmissionToJobDiva,
  useSubmissions,
  useUpdateSubmissionStatus,
} from '@/features/sourcing/axiom/hooks/use-submissions';
import {
  type SubmissionCreateRequest,
  type SubmissionItem,
  type SubmissionListResponse,
  type SubmissionStatus,
} from '@/features/sourcing/axiom/types';

const STATUS_OPTS: { value: SubmissionStatus; label: string }[] = [
  { value: 'NEW', label: 'New' },
  { value: 'IN_REVIEW', label: 'In review' },
  { value: 'PUSHED_TO_JOBDIVA', label: 'Pushed to JobDiva' },
  { value: 'REJECTED', label: 'Rejected' },
];

const STATUS_CHIP: Record<SubmissionStatus, string> = {
  NEW: 'border-amber-200 bg-amber-50 text-amber-700',
  IN_REVIEW: 'border-sky-200 bg-sky-50 text-sky-700',
  PUSHED_TO_JOBDIVA: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  REJECTED: 'border-border bg-muted text-muted-foreground',
};

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

/** One-line KPI cell — label and value inline, never a boxed panel. */
function Stat({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <div className="flex items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0">
      <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </span>
      <span className={`text-sm font-bold tabular-nums ${accent ?? 'text-foreground'}`}>{value}</span>
    </div>
  );
}

function LogSubmissionDialog() {
  const [open, setOpen] = useState(false);
  const { data: vendors } = useVendorProfiles();
  const create = useCreateSubmission();
  const [form, setForm] = useState<SubmissionCreateRequest>({ vendor_id: '', candidate_name: '' });

  function set<K extends keyof SubmissionCreateRequest>(key: K, value: SubmissionCreateRequest[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function handleSubmit() {
    create.mutate(form, {
      onSuccess: () => {
        setOpen(false);
        setForm({ vendor_id: '', candidate_name: '' });
      },
    });
  }

  const canSubmit = form.vendor_id && form.candidate_name.trim();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-1.5 size-4" /> Log submission
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Log a vendor submission</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Vendor *</label>
            <Select value={form.vendor_id} onValueChange={(v) => set('vendor_id', v)}>
              <SelectTrigger className="mt-1">
                <SelectValue placeholder="Select vendor" />
              </SelectTrigger>
              <SelectContent>
                {(vendors ?? []).map((v) => (
                  <SelectItem key={v.vendor_id} value={v.vendor_id}>
                    {v.vendor_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Candidate name *</label>
              <Input className="mt-1" value={form.candidate_name} onChange={(e) => set('candidate_name', e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Email</label>
              <Input className="mt-1" value={form.candidate_email ?? ''} onChange={(e) => set('candidate_email', e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Role / JD</label>
              <Input className="mt-1" placeholder="e.g. AMEX .Net Developer" value={form.job_title ?? ''} onChange={(e) => set('job_title', e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Location</label>
              <Input className="mt-1" value={form.current_location ?? ''} onChange={(e) => set('current_location', e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pay rate</label>
              <Input className="mt-1" placeholder="e.g. $80/hr" value={form.pay_rate ?? ''} onChange={(e) => set('pay_rate', e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Resume link</label>
              <Input className="mt-1" value={form.resume_url ?? ''} onChange={(e) => set('resume_url', e.target.value)} />
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Notes</label>
            <Textarea className="mt-1" rows={2} value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={create.isPending}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={!canSubmit || create.isPending}>
            {create.isPending ? (
              <span className="inline-flex items-center gap-2"><Spinner className="size-4" /> Saving…</span>
            ) : (
              'Log submission'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StatusControl({ item }: { item: SubmissionItem }) {
  const update = useUpdateSubmissionStatus();
  return (
    <Select
      value={item.status}
      onValueChange={(v) => update.mutate({ id: item.submission_id, status: v as SubmissionStatus })}
    >
      <SelectTrigger className={`h-7 w-[150px] border text-[11px] font-medium ${STATUS_CHIP[item.status]}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {STATUS_OPTS.map((o) => (
          <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function PushToJobDivaButton({ item }: { item: SubmissionItem }) {
  const push = usePushSubmissionToJobDiva();

  if (item.status === 'PUSHED_TO_JOBDIVA') {
    return (
      <span className="inline-flex items-center whitespace-nowrap border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
        In JobDiva{item.jobdiva_submittal_id ? ` · #${item.jobdiva_submittal_id}` : ''}
      </span>
    );
  }

  const noJob = !item.requirement_id;
  return (
    <div className="space-y-1">
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button size="sm" className="h-7 px-2.5 text-xs" disabled={push.isPending || noJob} title={noJob ? 'No linked JobDiva job' : undefined}>
            {push.isPending ? (
              <span className="inline-flex items-center gap-1.5">
                <Spinner className="size-3.5" /> Pushing…
              </span>
            ) : (
              'Push to JobDiva'
            )}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Push {item.candidate_name} to JobDiva?</AlertDialogTitle>
            <AlertDialogDescription>
              This creates the candidate in JobDiva and submits them to{' '}
              <span className="font-medium text-foreground">{item.job_title ?? 'the linked job'}</span>.
              This is a real write to JobDiva and can&apos;t be undone from here.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => push.mutate(item.submission_id)}>
              Push to JobDiva
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {item.push_error ? (
        <p className="max-w-[200px] text-[11px] text-red-600">{item.push_error}</p>
      ) : null}
      {noJob ? (
        <p className="text-[11px] text-muted-foreground">No linked JobDiva job</p>
      ) : null}
    </div>
  );
}

export function SubmissionsWorkbench({ initialData }: { initialData?: SubmissionListResponse }) {
  const { data, isFetching } = useSubmissions(initialData);
  const [search, setSearch] = useState('');

  const items: SubmissionItem[] = data?.items ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((s) =>
      [s.candidate_name, s.vendor_name, s.job_title, s.candidate_email]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [items, search]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-stretch border border-border bg-card">
        <Stat label="Total" value={data?.total ?? 0} />
        <Stat label="New" value={data?.new_count ?? 0} accent="text-amber-600" />
        <Stat label="In review" value={data?.in_review_count ?? 0} accent="text-sky-600" />
        <Stat label="Pushed to JobDiva" value={data?.pushed_count ?? 0} accent="text-emerald-600" />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search candidate, vendor, role..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <div className="flex items-center gap-3">
          {isFetching ? (
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground"><Spinner className="size-3.5" /> Refreshing…</span>
          ) : null}
          <LogSubmissionDialog />
        </div>
      </div>

      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2">Candidate</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Location</th>
                <th className="px-3 py-2">Rate</th>
                <th className="px-3 py-2">Resume</th>
                <th className="px-3 py-2">Vendor</th>
                <th className="px-3 py-2">Role</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">JobDiva</th>
                <th className="px-3 py-2 text-right">Received</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-3 py-8 text-center text-muted-foreground">
                    {items.length === 0
                      ? 'No submissions yet. When a vendor replies with a candidate, log it here.'
                      : 'No submissions match your search.'}
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.submission_id} className="border-b border-border/50 transition-colors last:border-0 hover:bg-muted/30">
                    <td className="max-w-[14rem] px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold text-foreground">{s.candidate_name}</span>
                        {s.source === 'EMAIL' ? (
                          <span className="inline-flex shrink-0 items-center border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700">
                            Email
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td
                      className="max-w-[13rem] truncate px-3 py-2 text-muted-foreground"
                      title={s.candidate_email ?? undefined}
                    >
                      {s.candidate_email ?? '—'}
                    </td>
                    <td className="max-w-[9rem] truncate px-3 py-2 text-muted-foreground">
                      {s.current_location ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-muted-foreground">
                      {s.pay_rate ?? '—'}
                    </td>
                    <td className="px-3 py-2">
                      {s.resume_storage_url || s.resume_url ? (
                        <a
                          href={(s.resume_storage_url || s.resume_url) ?? '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-primary hover:underline"
                          title={s.resume_file_name ?? undefined}
                        >
                          📎 Resume
                        </a>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="max-w-[12rem] truncate px-3 py-2 text-muted-foreground">
                      {s.vendor_name}
                    </td>
                    <td className="max-w-[14rem] px-3 py-2">
                      {s.requirement_id ? (
                        <a
                          href={`/axiom/sourcing/requirements/${s.requirement_id}`}
                          className="block truncate text-foreground hover:text-primary hover:underline"
                          title={s.job_title ?? undefined}
                        >
                          {s.job_title ?? 'Untitled'}
                        </a>
                      ) : (
                        <span className="block truncate text-foreground" title={s.job_title ?? undefined}>
                          {s.job_title ?? '—'}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2"><StatusControl item={s} /></td>
                    <td className="px-3 py-2"><PushToJobDivaButton item={s} /></td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">{fmtDate(s.created_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
