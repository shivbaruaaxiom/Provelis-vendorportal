'use client';

import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, MailCheck, Send, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  useSendSurvey,
  useSurveyPreview,
  useSurveyStatus,
} from '@/features/surveys/axiom/hooks';
import type {
  SurveyQuestion,
  SurveyRecipient,
  SurveyStatus,
} from '@/features/surveys/axiom/types';

function fmtDate(value: string | null | undefined) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

function formatAnswer(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) return value.length ? value.join(', ') : '—';
  return String(value);
}

function StatusPill({ status }: { status: string }) {
  const failed = status === 'FAILED';
  return (
    <span
      className={`inline-flex items-center gap-1.5 border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
        failed
          ? 'border-destructive/30 bg-destructive/10 text-destructive'
          : 'border-border bg-muted text-muted-foreground'
      }`}
    >
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </span>
  );
}

export function SurveyWorkbench({ initialData }: { initialData?: SurveyStatus }) {
  const { data } = useSurveyStatus(initialData);
  const sendMutation = useSendSurvey();
  const [viewing, setViewing] = useState<SurveyRecipient | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const preview = useSurveyPreview(reviewOpen);

  const questions: SurveyQuestion[] = data?.questions ?? [];
  const recipients = data?.recipients ?? [];
  const stats = useMemo(
    () => [
      { label: 'Active vendors', value: data?.active_vendor_count ?? 0 },
      { label: 'Sent', value: data?.sent ?? 0 },
      { label: 'Opened', value: data?.opened ?? 0 },
      { label: 'Responded', value: data?.responded ?? 0 },
    ],
    [data],
  );
  const questionLabels = useMemo(
    () => Object.fromEntries(questions.map((q) => [q.id, q.label])),
    [questions],
  );

  const previewData = preview.data;

  // Selection: default to every vendor that has an email, refreshed whenever a
  // fresh preview loads.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (previewData) {
      setSelected(
        new Set(
          previewData.recipients.filter((r) => r.will_send).map((r) => r.vendor_id),
        ),
      );
    }
  }, [previewData]);

  const selectableIds = useMemo(
    () => (previewData?.recipients ?? []).filter((r) => r.will_send).map((r) => r.vendor_id),
    [previewData],
  );
  const allSelected =
    selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));
  const selectedCount = selected.size;

  function toggleOne(vendorId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(vendorId)) next.delete(vendorId);
      else next.add(vendorId);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(selectableIds));
  }

  function handleSend() {
    sendMutation.mutate(Array.from(selected), {
      onSuccess: () => setReviewOpen(false),
    });
  }

  return (
    <div className="space-y-3">
      {/* Summary strip + send action on one line */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-stretch border border-border bg-card">
          {stats.map((s) => (
            <div
              key={s.label}
              className="flex items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0"
            >
              <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                {s.label}
              </span>
              <span className="text-sm font-bold tabular-nums text-foreground">{s.value}</span>
            </div>
          ))}
        </div>
        <Button onClick={() => setReviewOpen(true)}>
          <Send className="mr-1.5 size-4" />
          Send to all vendors
        </Button>
      </div>

      {/* Recipients */}
      {recipients.length === 0 ? (
        <Card className="flex flex-wrap items-center gap-2 px-3 py-3">
          <MailCheck className="size-4 shrink-0 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">No survey sent yet.</span> Use “Send
            to all vendors” to start collecting availability — responses enrich vendor profiles
            and improve job matching.
          </p>
        </Card>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <Table className="w-full">
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="ax-label min-w-[200px]">Vendor</TableHead>
                  <TableHead className="ax-label min-w-[200px]">Email</TableHead>
                  <TableHead className="ax-label w-[90px]">Status</TableHead>
                  <TableHead className="ax-label w-[100px]">Sent</TableHead>
                  <TableHead className="ax-label w-[100px]">Responded</TableHead>
                  <TableHead className="ax-label w-[110px] pr-4 text-right">Response</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recipients.map((r) => (
                  <TableRow key={r.vendor_id}>
                    <TableCell className="font-medium text-foreground">{r.vendor_name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {r.email ?? '—'}
                    </TableCell>
                    <TableCell>
                      <StatusPill status={r.status} />
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {fmtDate(r.sent_at)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {r.responded_at ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="size-3.5" />
                          {fmtDate(r.responded_at)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      {r.answers ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => setViewing(r)}
                        >
                          View
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}

      {/* Review-before-send modal (human in the loop) */}
      <Dialog open={reviewOpen} onOpenChange={(open) => !open && setReviewOpen(false)}>
        <DialogContent className="max-h-[85vh] gap-0 overflow-hidden p-0 sm:max-w-2xl">
          <DialogHeader className="border-b px-6 py-4">
            <DialogTitle>Review before sending</DialogTitle>
            <DialogDescription>
              Confirm who receives the survey and what it says. Each vendor gets a unique secure
              link; re-sending refreshes existing links.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[60vh] space-y-5 overflow-y-auto px-6 py-4">
            {preview.isPending ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Building preview…
              </div>
            ) : preview.isError || !previewData ? (
              <div className="rounded border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
                {preview.error instanceof Error
                  ? preview.error.message
                  : 'Failed to build the preview.'}
              </div>
            ) : (
              <>
                {/* Recipient summary — inline, no boxed numbers */}
                <div className="flex flex-wrap items-stretch border border-border bg-card">
                  <div className="flex items-baseline gap-2 border-r border-border px-3 py-2">
                    <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                      Will receive
                    </span>
                    <span className="text-sm font-bold tabular-nums text-foreground">
                      {previewData.send_count}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2 border-r border-border px-3 py-2">
                    <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                      Skipped (no email)
                    </span>
                    <span className="text-sm font-bold tabular-nums text-amber-600 dark:text-amber-400">
                      {previewData.skip_count}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2 px-3 py-2">
                    <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                      Active vendors
                    </span>
                    <span className="text-sm font-bold tabular-nums text-foreground">
                      {previewData.total}
                    </span>
                  </div>
                </div>

                {/* Email preview */}
                <div>
                  <p className="ax-label mb-1.5">Email</p>
                  <div className="border border-border bg-card">
                    <p className="border-b border-border/60 px-3 py-2 text-sm font-medium text-foreground">
                      {previewData.subject}
                    </p>
                    <p className="whitespace-pre-wrap px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                      {previewData.text_body}
                    </p>
                  </div>
                </div>

                {/* Questions */}
                <div>
                  <p className="ax-label mb-1.5">Questions vendors will answer</p>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                    {previewData.questions.map((q) => (
                      <li key={q.id}>
                        {q.label}
                        {q.required ? <span className="text-destructive"> *</span> : null}
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Recipients list (select / deselect) */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <p className="ax-label">
                      Recipients ({selectedCount} of {previewData.send_count} selected)
                    </p>
                    {selectableIds.length > 0 ? (
                      <button
                        type="button"
                        onClick={toggleAll}
                        className="text-xs font-medium text-primary hover:underline"
                      >
                        {allSelected ? 'Deselect all' : 'Select all'}
                      </button>
                    ) : null}
                  </div>
                  <div className="max-h-56 overflow-y-auto border border-border">
                    <table className="w-full text-sm">
                      <tbody className="divide-y divide-border/60">
                        {previewData.recipients.map((r) => (
                          <tr key={r.vendor_id} className={r.will_send ? '' : 'opacity-60'}>
                            <td className="w-9 px-3 py-1.5">
                              <input
                                type="checkbox"
                                className="size-4 cursor-pointer accent-[#742775] disabled:cursor-not-allowed"
                                checked={selected.has(r.vendor_id)}
                                disabled={!r.will_send}
                                onChange={() => toggleOne(r.vendor_id)}
                                aria-label={`Select ${r.vendor_name}`}
                              />
                            </td>
                            <td className="px-3 py-1.5 text-foreground">{r.vendor_name}</td>
                            <td className="px-3 py-1.5 text-muted-foreground">
                              {r.will_send ? (
                                r.email
                              ) : (
                                <span className="italic text-amber-600 dark:text-amber-400">
                                  No email — will be skipped
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>

          <DialogFooter className="border-t px-6 py-4">
            <Button variant="outline" onClick={() => setReviewOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSend}
              disabled={sendMutation.isPending || preview.isPending || selectedCount === 0}
            >
              {sendMutation.isPending ? (
                <Loader2 className="mr-1.5 size-4 animate-spin" />
              ) : (
                <Send className="mr-1.5 size-4" />
              )}
              {`Send to ${selectedCount} vendor${selectedCount === 1 ? '' : 's'}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Response viewer */}
      <Dialog open={Boolean(viewing)} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="size-4 text-muted-foreground" />
              {viewing?.vendor_name}
            </DialogTitle>
            <DialogDescription>Submitted {fmtDate(viewing?.responded_at)}</DialogDescription>
          </DialogHeader>
          <dl className="space-y-3">
            {viewing?.answers
              ? Object.entries(viewing.answers).map(([key, value]) => (
                  <div key={key}>
                    <dt className="ax-label">{questionLabels[key] ?? key}</dt>
                    <dd className="mt-0.5 text-sm text-foreground">{formatAnswer(value)}</dd>
                  </div>
                ))
              : null}
          </dl>
        </DialogContent>
      </Dialog>
    </div>
  );
}
