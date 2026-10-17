'use client';

import { withBasePath } from '@/lib/base-path';
import { useState } from 'react';
import { Loader2, FilePlus2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

/**
 * Vendor-initiated signing entry point. POSTs to the self-initiate route, which
 * creates a vendor-owned invite + token, then hands off to the submit → sign flow.
 */
export function VendorStartAgreementButton() {
  const [busy, setBusy] = useState(false);

  async function start() {
    setBusy(true);
    try {
      const res = await fetch(withBasePath('/api/aca/vendor/self-initiate'), { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as { submitUrl?: string; error?: string };
      if (!res.ok || !data.submitUrl) {
        toast.error(data.error ?? 'Could not start a new agreement.');
        setBusy(false);
        return;
      }
      window.location.assign(data.submitUrl);
    } catch {
      toast.error('Could not start a new agreement.');
      setBusy(false);
    }
  }

  return (
    <Button size="sm" onClick={start} disabled={busy}>
      {busy ? (
        <>
          <Loader2 className="mr-1 size-3.5 animate-spin" /> Starting…
        </>
      ) : (
        <>
          <FilePlus2 className="mr-1 size-3.5" /> Sign an agreement
        </>
      )}
    </Button>
  );
}
