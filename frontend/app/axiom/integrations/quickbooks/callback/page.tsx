'use client';

import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { getBackendBaseUrl } from '@/lib/backend-auth';

const QUICKBOOKS_POPUP_MESSAGE = 'quickbooks-oauth-result';

export default function QuickbooksPopupCallbackPage() {
  const [statusMessage, setStatusMessage] = useState('Finalizing QuickBooks connection...');

  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const realmId = url.searchParams.get('realmId');

    if (!code || !state || !realmId) {
      setStatusMessage('Missing OAuth callback parameters.');
      window.opener?.postMessage(
        {
          type: QUICKBOOKS_POPUP_MESSAGE,
          success: false,
          error: 'QuickBooks callback is missing required parameters.',
        },
        window.location.origin
      );
      return;
    }

    const callbackUrl = new URL(`${getBackendBaseUrl()}/api/v1/integrations/qb/callback`);
    callbackUrl.searchParams.set('code', code);
    callbackUrl.searchParams.set('state', state);
    callbackUrl.searchParams.set('realmId', realmId);

    void fetch(callbackUrl.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
    })
      .then(async (response) => {
        const payload = (await response.json()) as { detail?: string };
        if (!response.ok) {
          throw new Error(payload.detail || 'QuickBooks connection failed.');
        }

        setStatusMessage('QuickBooks connected. Closing popup...');
        window.opener?.postMessage(
          {
            type: QUICKBOOKS_POPUP_MESSAGE,
            success: true,
          },
          window.location.origin
        );

        window.setTimeout(() => {
          window.close();
        }, 800);
      })
      .catch((error: unknown) => {
        const message =
          error instanceof Error ? error.message : 'QuickBooks connection failed.';
        setStatusMessage(message);
        window.opener?.postMessage(
          {
            type: QUICKBOOKS_POPUP_MESSAGE,
            success: false,
            error: message,
          },
          window.location.origin
        );
      });
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6">
      <div className="w-full max-w-md rounded-[2rem] border border-border bg-card p-8 shadow-lg">
        <div className="flex items-center gap-3 text-foreground">
          <div className="rounded-2xl bg-primary/10 p-3 text-primary">
            <LoaderCircle className="h-5 w-5 animate-spin" />
          </div>
          <div>
            <p className="text-sm uppercase tracking-[0.22em] text-muted-foreground">
              QuickBooks OAuth
            </p>
            <h1 className="mt-1 text-xl font-semibold">Completing secure connection</h1>
          </div>
        </div>
        <p className="mt-6 text-sm leading-6 text-muted-foreground">{statusMessage}</p>
      </div>
    </main>
  );
}
