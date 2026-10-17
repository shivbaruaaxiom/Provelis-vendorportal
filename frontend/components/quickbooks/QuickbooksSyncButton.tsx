'use client';

import { withBasePath } from '@/lib/base-path';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { LoaderCircle, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface QuickbooksSyncResponse {
  sync_run_id: string;
  realm_id: string;
  entity_name: string;
  trigger_source: string;
  status: string;
  started_at: string;
  finished_at: string;
  records_fetched: number;
  records_inserted: number;
  records_updated: number;
  records_deleted: number;
}

interface QuickbooksSyncButtonProps {
  endpoint: string;
  idleLabel: string;
  loadingLabel: string;
  successLabel: string;
  fullSync?: boolean;
  onSuccess?: (result: QuickbooksSyncResponse) => void | Promise<void>;
  className?: string;
}

export function QuickbooksSyncButton({
  endpoint,
  idleLabel,
  loadingLabel,
  successLabel,
  fullSync = false,
  onSuccess,
  className,
}: QuickbooksSyncButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [isSyncing, setIsSyncing] = useState(false);

  async function handleSync() {
    setIsSyncing(true);

    try {
      const url = fullSync
        ? `${endpoint}${endpoint.includes('?') ? '&' : '?'}full_sync=true`
        : endpoint;
      const response = await fetch(withBasePath(url), {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: '{}',
      });

      const payload = (await response.json().catch(() => null)) as
        | QuickbooksSyncResponse
        | { detail?: string }
        | null;

      if (!response.ok) {
        const detail =
          payload && 'detail' in payload && typeof payload.detail === 'string'
            ? payload.detail
            : 'Sync failed.';
        throw new Error(detail);
      }

      if (!payload) {
        throw new Error('Sync finished without a readable response.');
      }

      const result = payload as QuickbooksSyncResponse;
      await onSuccess?.(result);
      toast.success(successLabel, {
        duration: Infinity,
        description: (
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
            <span><span className="font-semibold">{result.records_fetched}</span> fetched</span>
            <span>·</span>
            <span><span className="font-semibold">{result.records_inserted}</span> added</span>
            <span>·</span>
            <span><span className="font-semibold">{result.records_updated}</span> updated</span>
            <span>·</span>
            <span><span className="font-semibold">{result.records_deleted}</span> removed</span>
          </div>
        ),
      });
      startTransition(() => {
        router.refresh();
      });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to start sync.',
        { duration: Infinity }
      );
    } finally {
      setIsSyncing(false);
    }
  }

  const disabled = isSyncing || isPending;

  return (
    <Button onClick={handleSync} disabled={disabled} className={cn('gap-2', className)}>
      {disabled ? (
        <>
          <LoaderCircle className="size-4 animate-spin" />
          {loadingLabel}
        </>
      ) : (
        <>
          <RefreshCw className="size-4" />
          {idleLabel}
        </>
      )}
    </Button>
  );
}
