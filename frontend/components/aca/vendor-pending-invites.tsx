'use client';

import { withBasePath } from '@/lib/base-path';
import { useState } from 'react';
import { FileSignature, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface VendorPendingInvite {
  id: number;
  templateName: string | null;
  createdAt: string | null;
}

function fmtDate(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function VendorPendingInvites({ invites }: { invites: VendorPendingInvite[] }) {
  const [startingId, setStartingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (invites.length === 0) return null;

  async function start(id: number) {
    setStartingId(id);
    setError(null);
    try {
      const res = await fetch(withBasePath(`/api/aca/vendor/invites/${id}/start`), { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as { submitUrl?: string; error?: string };
      if (!res.ok || !data.submitUrl) {
        setError(data.error ?? 'Could not start signing. Please try again.');
        setStartingId(null);
        return;
      }
      // Hand off to the existing token-based submit → sign flow.
      window.location.assign(data.submitUrl);
    } catch {
      setError('Could not start signing. Please try again.');
      setStartingId(null);
    }
  }

  return (
    <div className="border border-border bg-card">
      <div className="border-b border-border px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Action needed — signature requested
      </div>
      <ul className="divide-y divide-border">
        {invites.map((inv) => (
          <li key={inv.id} className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="flex items-center gap-2">
              <FileSignature className="size-4 text-primary" />
              <div>
                <p className="text-sm font-medium">{inv.templateName ?? 'Supplier Services Agreement'}</p>
                {inv.createdAt && (
                  <p className="text-xs text-muted-foreground">Requested {fmtDate(inv.createdAt)}</p>
                )}
              </div>
            </div>
            <Button size="sm" onClick={() => start(inv.id)} disabled={startingId === inv.id}>
              {startingId === inv.id ? (
                <>
                  <Loader2 className="mr-1 size-3.5 animate-spin" /> Starting…
                </>
              ) : (
                'Sign now'
              )}
            </Button>
          </li>
        ))}
      </ul>
      {error && <p className="px-4 pb-3 text-xs text-destructive">{error}</p>}
    </div>
  );
}
