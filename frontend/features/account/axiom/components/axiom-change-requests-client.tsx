'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import type { VendorChangeRequestItem } from '@/lib/account-changes';

interface AxiomChangeRequestsClientProps {
  requests: VendorChangeRequestItem[];
  loadError?: string | null;
}

function formatAddress(addr: Record<string, string | null> | null | undefined) {
  if (!addr) return '—';
  const parts = [
    addr.line1,
    addr.line2,
    [addr.city, addr.state].filter(Boolean).join(', '),
    addr.postal_code,
    addr.country,
  ].filter((part) => part && String(part).trim());
  return parts.length > 0 ? parts.join(' · ') : '—';
}

export function AxiomChangeRequestsClient({
  requests,
  loadError,
}: AxiomChangeRequestsClientProps) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});

  async function act(id: string, action: 'approve' | 'reject') {
    setError(null);
    setBusyId(id);
    try {
      const response = await fetch(
        `/api/axiom/vendor-change-requests/${id}/${action}`,
        action === 'reject'
          ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ review_note: rejectNotes[id] ?? null }),
            }
          : { method: 'POST' }
      );
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(data.detail ?? `Could not ${action} the request.`);
        return;
      }
      router.refresh();
    } catch {
      setError(`Could not ${action} the request. Please try again.`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {loadError ? (
        <Card className="border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          {loadError}
        </Card>
      ) : null}
      {error ? (
        <Card className="border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          {error}
        </Card>
      ) : null}

      {requests.length === 0 ? (
        <Card className="p-10 text-center">
          <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-muted">
            <Building2 className="size-5 text-muted-foreground/60" />
          </div>
          <p className="text-sm font-medium text-foreground">No pending change requests</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Vendor account change requests will appear here for review.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {requests.map((request) => {
            const busy = busyId === request.change_request_id;
            return (
              <Card key={request.change_request_id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      {request.vendor_name ?? 'Vendor'} — bill-to address change
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Requested by {request.requested_by_name ?? 'vendor user'} ·{' '}
                      {new Date(request.requested_at).toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-border bg-muted/20 p-3">
                    <p className="ax-label">Current</p>
                    <p className="mt-1 text-sm text-foreground">
                      {formatAddress(request.current_value)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                    <p className="ax-label text-emerald-700 dark:text-emerald-400">Proposed</p>
                    <p className="mt-1 text-sm text-foreground">
                      {formatAddress(request.proposed_value)}
                    </p>
                  </div>
                </div>

                <Textarea
                  className="mt-3"
                  placeholder="Reason (required if rejecting)"
                  value={rejectNotes[request.change_request_id] ?? ''}
                  onChange={(event) =>
                    setRejectNotes((prev) => ({
                      ...prev,
                      [request.change_request_id]: event.target.value,
                    }))
                  }
                />

                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => act(request.change_request_id, 'approve')}
                    className="gap-1.5"
                  >
                    <Check className="size-3.5" />
                    Approve &amp; write to QuickBooks
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => act(request.change_request_id, 'reject')}
                    className="gap-1.5"
                  >
                    <X className="size-3.5" />
                    Reject
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
