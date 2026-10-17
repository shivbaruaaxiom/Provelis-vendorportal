'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, Mail, Search } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import {
  useMatchVendors,
  usePreviewVendorOutreach,
  useSendVendorOutreach,
} from '@/features/sourcing/axiom/hooks/use-match-and-outreach';
import {
  type OutreachPreviewResponse,
  type VendorMatchItem,
} from '@/features/sourcing/axiom/types';

interface Props {
  requirementId: string;
  jobTitle: string | null;
  /** Small inline trigger for dense table rows. */
  compact?: boolean;
}

export function FindVendorsDialog({ requirementId, jobTitle, compact = false }: Props) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'select' | 'preview'>('select');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showCustomize, setShowCustomize] = useState(false);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<OutreachPreviewResponse | null>(null);

  const match = useMatchVendors();
  const previewMut = usePreviewVendorOutreach();
  const send = useSendVendorOutreach();

  const matches: VendorMatchItem[] = match.data?.matches ?? [];

  function reset() {
    setStep('select');
    setSelected(new Set());
    setShowCustomize(false);
    setSubject('');
    setMessage('');
    setPreview(null);
  }

  // Run the match when the dialog opens.
  useEffect(() => {
    if (!open) {
      reset();
      return;
    }
    match.mutate(
      { requirement_id: requirementId },
      {
        onSuccess: (data) => {
          setSelected(new Set(data.matches.filter((m) => m.has_email).map((m) => m.vendor_id)));
        },
      }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, requirementId]);

  function toggle(vendorId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(vendorId)) next.delete(vendorId);
      else next.add(vendorId);
      return next;
    });
  }

  function handlePreview() {
    previewMut.mutate(
      {
        requirement_id: requirementId,
        vendor_ids: Array.from(selected),
        subject: subject.trim() || null,
        message: message.trim() || null,
      },
      {
        onSuccess: (data) => {
          setPreview(data);
          setStep('preview');
        },
      }
    );
  }

  function handleSend() {
    send.mutate(
      {
        requirement_id: requirementId,
        vendor_ids: Array.from(selected),
        subject: subject.trim() || null,
        message: message.trim() || null,
      },
      { onSuccess: () => setOpen(false) }
    );
  }

  const selectedCount = selected.size;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {compact ? (
          <Button size="sm" className="h-7 px-2.5 text-xs">
            <Search className="mr-1 size-3.5" /> Find vendors
          </Button>
        ) : (
          <Button>
            <Search className="mr-2 size-4" /> Find &amp; email vendors
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[88vh] overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {step === 'select' ? 'Source vendors for this role' : 'Review &amp; confirm'}
          </DialogTitle>
          <DialogDescription>
            {step === 'select' ? (
              <>
                Rough match of the job description against vendor profiles. Select vendors to
                email for{' '}
                <span className="font-medium text-foreground">{jobTitle ?? 'this role'}</span>.
              </>
            ) : (
              <>This is exactly what will be sent. Review before sending.</>
            )}
          </DialogDescription>
        </DialogHeader>

        {/* STEP 1 — SELECT */}
        {step === 'select' ? (
          <>
            {match.isPending ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                <Spinner className="size-4" /> Matching vendors…
              </div>
            ) : matches.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                No vendor profiles matched this JD.
                <p className="mt-1 text-xs">
                  Add specializations to vendors on the Vendor Profiles page to improve matching.
                </p>
              </div>
            ) : (
              <div className="max-h-[42vh] space-y-1.5 overflow-y-auto pr-1">
                {match.data?.jd_keywords?.length ? (
                  <p className="pb-1 text-xs text-muted-foreground">
                    Matched on:{' '}
                    <span className="text-foreground">
                      {match.data.jd_keywords.slice(0, 10).join(', ')}
                    </span>
                  </p>
                ) : null}
                {matches.map((m) => {
                  const checked = selected.has(m.vendor_id);
                  return (
                    <label
                      key={m.vendor_id}
                      className="flex cursor-pointer items-start gap-3 rounded border border-border/60 p-3 transition-colors hover:bg-muted/40"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() => toggle(m.vendor_id)}
                        disabled={!m.has_email}
                        className="mt-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground">{m.vendor_name}</span>
                          <span className="inline-flex items-center rounded border border-primary/20 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                            score {m.score}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {m.has_email ? m.email : 'No email on file — cannot send'}
                        </p>
                        {m.matched_terms.length > 0 ? (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {m.matched_terms.slice(0, 8).map((t) => (
                              <span
                                key={t}
                                className="inline-block rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            {matches.length > 0 ? (
              <div className="border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setShowCustomize((v) => !v)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  {showCustomize ? 'Hide email customization' : 'Customize email (optional)'}
                </button>
                {showCustomize ? (
                  <div className="mt-2 space-y-2">
                    <Input
                      placeholder="Subject (optional)"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                    />
                    <Textarea
                      placeholder="Custom message (optional — leave blank to use the default candidate-request template)"
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      rows={4}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={handlePreview}
                disabled={selectedCount === 0 || previewMut.isPending}
              >
                {previewMut.isPending ? (
                  <span className="inline-flex items-center gap-2">
                    <Spinner className="size-4" /> Building preview…
                  </span>
                ) : (
                  <>
                    Preview email ({selectedCount})
                  </>
                )}
              </Button>
            </DialogFooter>
          </>
        ) : (
          /* STEP 2 — PREVIEW */
          <>
            <div className="max-h-[52vh] space-y-3 overflow-y-auto pr-1">
              <div className="rounded border border-border bg-muted/30 p-3 text-sm">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Recipients ({preview?.send_count ?? 0})
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {preview?.recipients.map((r) => (
                    <span
                      key={r.vendor_id}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
                        r.will_send
                          ? 'border-border bg-background text-foreground'
                          : 'border-amber-200 bg-amber-50 text-amber-700'
                      }`}
                      title={r.email ?? 'No email on file'}
                    >
                      {r.vendor_name}
                      {!r.will_send ? ' · no email' : ''}
                    </span>
                  ))}
                </div>
                {preview && preview.skip_count > 0 ? (
                  <p className="mt-2 text-[11px] text-amber-700">
                    {preview.skip_count} vendor(s) have no email and will be skipped.
                  </p>
                ) : null}
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Subject
                </p>
                <p className="mt-1 text-sm font-medium text-foreground">{preview?.subject}</p>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Email body
                </p>
                <div
                  className="mt-1 rounded border border-border bg-background p-4 text-sm leading-relaxed [&_a]:text-primary [&_p]:my-2"
                  // Server-generated template with escaped content — safe to render.
                  dangerouslySetInnerHTML={{ __html: preview?.html_body ?? '' }}
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setStep('select')}
                disabled={send.isPending}
              >
                <ArrowLeft className="mr-1.5 size-4" /> Back
              </Button>
              <Button onClick={handleSend} disabled={send.isPending || (preview?.send_count ?? 0) === 0}>
                {send.isPending ? (
                  <span className="inline-flex items-center gap-2">
                    <Spinner className="size-4" /> Sending…
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <Mail className="size-4" /> Send to {preview?.send_count ?? 0} vendor
                    {preview?.send_count === 1 ? '' : 's'}
                  </span>
                )}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
