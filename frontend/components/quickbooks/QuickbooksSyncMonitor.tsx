'use client';

import { withBasePath } from '@/lib/base-path';
import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  LoaderCircle,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import { QuickbooksSyncButton } from '@/components/quickbooks/QuickbooksSyncButton';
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
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

interface QuickbooksConnectionResponse {
  id: string;
  realm_id: string;
  environment: string;
  access_token_expires_at: string;
  connected_at: string;
  is_active: boolean;
}

interface QuickbooksSyncRunSummaryResponse {
  sync_run_id: string;
  entity_name: string;
  trigger_source: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  records_fetched: number;
  records_upserted: number;
  records_deleted: number;
  error: string | null;
  duration_seconds: number | null;
}

interface QuickbooksSyncMonitorEntityResponse {
  entity_key: string;
  entity_name: string;
  label: string;
  scheduled: boolean;
  next_run_at: string | null;
  last_status: string | null;
  last_started_at: string | null;
  last_successful_sync_at: string | null;
  last_error: string | null;
  last_run_id: string | null;
  latest_run: QuickbooksSyncRunSummaryResponse | null;
  recent_runs: QuickbooksSyncRunSummaryResponse[];
}

interface QuickbooksSyncSchedulerResponse {
  enabled: boolean;
  paused: boolean;
  running: boolean;
  can_start: boolean;
  minute: number;
  entities: string[];
  next_run_at: string | null;
}

interface QuickbooksSyncMonitorResponse {
  server_time: string;
  scheduler: QuickbooksSyncSchedulerResponse;
  connection: QuickbooksConnectionResponse | null;
  entities: QuickbooksSyncMonitorEntityResponse[];
}

const SYNC_ENDPOINTS: Record<string, string> = {
  purchase_orders: '/api/axiom/quickbooks/sync/purchase-orders',
  vendors: '/api/axiom/quickbooks/sync/vendors',
  workers: '/api/axiom/quickbooks/sync/workers',
  bills: '/api/axiom/quickbooks/sync/bills',
};

function formatDateTime(value: string | null) {
  if (!value) return 'Not available';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function formatDuration(seconds: number | null) {
  if (seconds === null || Number.isNaN(seconds)) return 'N/A';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.round(seconds % 60);
  return `${minutes}m ${remainingSeconds}s`;
}

function formatCountdown(now: Date, nextRunAt: string | null) {
  if (!nextRunAt) return 'No scheduled run';
  const diffMs = new Date(nextRunAt).getTime() - now.getTime();
  if (diffMs <= 0) return 'Due now';
  const totalSeconds = Math.floor(diffMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  return `${minutes}m ${seconds}s`;
}

function statusTone(status: string | null) {
  switch (status) {
    case 'SUCCESS':
      return {
        label: 'Success',
        pill: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400',
      };
    case 'FAILED':
      return {
        label: 'Failed',
        pill: 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400',
      };
    case 'RUNNING':
      return {
        label: 'Running',
        pill: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-400',
      };
    default:
      return {
        label: 'Idle',
        pill: 'border-border bg-muted text-muted-foreground',
      };
  }
}

function schedulerLabel(monitor: QuickbooksSyncMonitorResponse) {
  const s = monitor.scheduler;
  if (!s.enabled) return 'Disabled';
  if (s.running) return 'Running';
  if (s.paused) return 'Paused';
  return 'Stopped';
}

interface StatCell {
  label: string;
  value: string;
  tone?: string;
}

/** One-line hairline KPI strip — numbers never get their own box. */
function StatStrip({
  items,
  className,
}: {
  items: StatCell[];
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-stretch bg-card', className)}>
      {items.map((item) => (
        <div
          key={item.label}
          className="flex min-w-0 items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0"
        >
          <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            {item.label}
          </span>
          <span className={cn('truncate text-sm font-bold tabular-nums', item.tone ?? 'text-foreground')}>
            {item.value}
          </span>
        </div>
      ))}
    </div>
  );
}

export function QuickbooksSyncMonitor() {
  const [monitor, setMonitor] = useState<QuickbooksSyncMonitorResponse | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isTogglingScheduler, setIsTogglingScheduler] = useState(false);
  const [now, setNow] = useState(new Date());
  const [expandedRuns, setExpandedRuns] = useState<Record<string, boolean>>({});
  const [fullSyncByEntity, setFullSyncByEntity] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void loadMonitor();
    const refreshInterval = window.setInterval(() => {
      void loadMonitor(false);
    }, 30000);
    const timerInterval = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => {
      window.clearInterval(refreshInterval);
      window.clearInterval(timerInterval);
    };
  }, []);

  async function loadMonitor(showRefreshingState = true) {
    if (showRefreshingState) setIsRefreshing(true);
    try {
      const response = await fetch(withBasePath('/api/axiom/quickbooks/monitor'), {
        headers: { Accept: 'application/json' },
      });
      const payload = (await response.json()) as
        | QuickbooksSyncMonitorResponse
        | { detail?: string };
      if (!response.ok) {
        throw new Error(
          'detail' in payload && typeof payload.detail === 'string'
            ? payload.detail
            : 'Unable to load sync monitor.',
        );
      }
      const result = payload as QuickbooksSyncMonitorResponse;
      setMonitor(result);
      setNow(new Date(result.server_time));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to load sync monitor.',
      );
    } finally {
      setIsLoading(false);
      if (showRefreshingState) setIsRefreshing(false);
    }
  }

  async function toggleScheduler(action: 'start' | 'stop') {
    setIsTogglingScheduler(true);
    try {
      const response = await fetch(
        `/api/axiom/quickbooks/scheduler/${action}`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: '{}',
        },
      );
      const payload = (await response.json()) as
        | QuickbooksSyncSchedulerResponse
        | { detail?: string };
      if (!response.ok) {
        throw new Error(
          'detail' in payload && typeof payload.detail === 'string'
            ? payload.detail
            : `Unable to ${action} QuickBooks scheduler.`,
        );
      }
      await loadMonitor(false);
      toast.success(
        action === 'start'
          ? 'QuickBooks auto-sync started.'
          : 'QuickBooks auto-sync stopped.',
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : `Unable to ${action} QuickBooks scheduler.`,
      );
    } finally {
      setIsTogglingScheduler(false);
    }
  }

  const schedulerConfigured = monitor?.scheduler.enabled ?? false;
  const schedulerRunning = monitor?.scheduler.running ?? false;
  const schedulerCanStart = monitor?.scheduler.can_start ?? schedulerConfigured;

  const overviewItems: StatCell[] = monitor
    ? [
        {
          label: 'Scheduler',
          value: schedulerLabel(monitor),
          tone: !schedulerConfigured
            ? 'text-muted-foreground'
            : schedulerRunning
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-amber-600 dark:text-amber-400',
        },
        { label: 'Next run', value: formatCountdown(now, monitor.scheduler.next_run_at) },
        {
          label: 'Connection',
          value: monitor.connection ? 'Connected' : 'Disconnected',
          tone: monitor.connection
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-red-600 dark:text-red-400',
        },
        { label: 'Realm', value: monitor.connection?.realm_id ?? 'N/A' },
        { label: 'Environment', value: monitor.connection?.environment ?? 'N/A' },
        { label: 'Coverage', value: `${monitor.scheduler.entities.length} scheduled` },
      ]
    : [];

  return (
    <div className="space-y-3">
      {/* Toolbar: overview KPI strip + scheduler actions on one line */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        {monitor ? (
          <StatStrip items={overviewItems} className="flex-1 border border-border" />
        ) : (
          <div className="flex-1" />
        )}
        <div className="flex flex-wrap gap-2">
          {schedulerRunning ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="destructive" size="sm" className="gap-2" disabled={isTogglingScheduler}>
                  {isTogglingScheduler ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <PauseCircle className="size-4" />
                  )}
                  Stop auto-sync
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Stop QuickBooks auto-sync?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Scheduled QuickBooks sync jobs will not run again until you start auto-sync.
                    Any sync already in progress may finish.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-white hover:bg-destructive/90"
                    onClick={() => void toggleScheduler('stop')}
                  >
                    Stop auto-sync
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : (
            <Button
              size="sm"
              className="gap-2"
              disabled={isTogglingScheduler || !schedulerCanStart}
              onClick={() => void toggleScheduler('start')}
            >
              {isTogglingScheduler ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <PlayCircle className="size-4" />
              )}
              Start auto-sync
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            disabled={isRefreshing}
            onClick={() => void loadMonitor()}
          >
            <RefreshCw className={cn('size-4', isRefreshing && 'animate-spin')} />
            {isRefreshing ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <p className="flex items-center gap-2 border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" />
          Loading QuickBooks sync monitor…
        </p>
      ) : !monitor ? (
        <p className="flex items-center gap-2 border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
          <AlertCircle className="size-4" />
          Sync monitor data is not available right now.
        </p>
      ) : (
        <>
          {!monitor.connection && (
            <div className="flex items-start gap-2 border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" />
              <p>
                <span className="font-medium">QuickBooks is not connected.</span>{' '}
                <span className="text-amber-800/80 dark:text-amber-200/80">
                  The scheduler can still count down, but sync runs will fail until the integration
                  is connected and healthy.
                </span>
              </p>
            </div>
          )}

          {/* Entity cards */}
          <div className="grid gap-3 xl:grid-cols-2 2xl:grid-cols-3">
            {monitor.entities.map((entity) => {
              const tone = statusTone(entity.last_status);
              const isRunning = entity.last_status === 'RUNNING';
              const runsOpen = expandedRuns[entity.entity_key] ?? false;
              const latest = entity.latest_run;
              const nextRunCountdown =
                entity.scheduled && schedulerRunning
                  ? formatCountdown(now, entity.next_run_at)
                  : entity.scheduled
                    ? 'Paused'
                    : 'Manual';

              return (
                <Card key={entity.entity_key} className="overflow-hidden p-0">
                  {/* Header — one line, no icon tile */}
                  <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
                    <div className="flex min-w-0 items-baseline gap-2">
                      <p className="ax-label truncate text-foreground">{entity.label}</p>
                      <span className="truncate text-[11px] text-muted-foreground">
                        {entity.scheduled
                          ? schedulerRunning
                            ? 'Hourly auto-sync'
                            : 'Auto-sync paused'
                          : 'Manual only'}
                      </span>
                    </div>
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center border px-2 py-0.5 text-[10px] font-medium',
                        tone.pill,
                      )}
                    >
                      {tone.label}
                    </span>
                  </div>

                  {/* Next run + latest stats */}
                  <StatStrip
                    items={[
                      { label: 'Next sync', value: nextRunCountdown },
                      { label: 'Last success', value: formatDateTime(entity.last_successful_sync_at) },
                      { label: 'Duration', value: formatDuration(latest?.duration_seconds ?? null) },
                      { label: 'Fetched', value: String(latest?.records_fetched ?? 0) },
                      { label: 'Upserted', value: String(latest?.records_upserted ?? 0) },
                      { label: 'Deleted', value: String(latest?.records_deleted ?? 0) },
                    ]}
                    className="border-b border-border bg-muted/20"
                  />

                  {/* Controls */}
                  <div className="space-y-3 p-3">
                    <div className="flex items-start justify-between gap-3 border border-border bg-muted/30 px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-foreground">Full sync</p>
                        <p className="text-[11px] leading-snug text-muted-foreground">
                          {fullSyncByEntity[entity.entity_key]
                            ? 'Fetch all records from QuickBooks (slower, re-upserts everything).'
                            : 'Fetch only records changed since the last successful sync.'}
                        </p>
                      </div>
                      <Switch
                        checked={fullSyncByEntity[entity.entity_key] ?? false}
                        onCheckedChange={(checked) =>
                          setFullSyncByEntity((prev) => ({
                            ...prev,
                            [entity.entity_key]: checked,
                          }))
                        }
                        disabled={isRunning}
                        aria-label={`Full sync for ${entity.label}`}
                      />
                    </div>

                    {isRunning ? (
                      <Button disabled className="w-full gap-2">
                        <LoaderCircle className="size-4 animate-spin" />
                        Sync in progress…
                      </Button>
                    ) : (
                      <QuickbooksSyncButton
                        endpoint={SYNC_ENDPOINTS[entity.entity_key]}
                        idleLabel={`${fullSyncByEntity[entity.entity_key] ? 'Full sync' : 'Sync'} ${entity.label}`}
                        loadingLabel="Syncing…"
                        successLabel={`${entity.label} sync completed`}
                        fullSync={fullSyncByEntity[entity.entity_key] ?? false}
                        className="w-full"
                        onSuccess={async () => {
                          await loadMonitor(false);
                        }}
                      />
                    )}

                    {entity.last_error && (
                      <div className="border border-red-200 bg-red-50/60 p-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                        <div className="flex items-center gap-1.5 font-medium">
                          <AlertCircle className="size-3.5 shrink-0" />
                          Last error
                        </div>
                        <p className="mt-1 line-clamp-4">{entity.last_error}</p>
                      </div>
                    )}

                    {/* Recent runs */}
                    <div>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between px-1 py-1.5 text-left transition-colors hover:bg-muted/40"
                        onClick={() =>
                          setExpandedRuns((prev) => ({
                            ...prev,
                            [entity.entity_key]: !runsOpen,
                          }))
                        }
                      >
                        <span className="flex items-center gap-2">
                          <span className="ax-label text-foreground">Recent runs</span>
                          {entity.recent_runs.length > 0 && (
                            <span className="border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {entity.recent_runs.length}
                            </span>
                          )}
                        </span>
                        <ChevronDown
                          className={cn(
                            'size-4 shrink-0 text-muted-foreground transition-transform duration-300',
                            runsOpen && 'rotate-180',
                          )}
                        />
                      </button>
                      <div
                        className="grid transition-[grid-template-rows] duration-300 ease-in-out"
                        style={{ gridTemplateRows: runsOpen ? '1fr' : '0fr' }}
                      >
                        <div className="overflow-hidden">
                          <div className="space-y-2 pt-2">
                            {entity.recent_runs.length > 0 ? (
                              entity.recent_runs.map((run) => {
                                const runT = statusTone(run.status);
                                return (
                                  <div
                                    key={run.sync_run_id}
                                    className="border border-border bg-background p-2 text-sm"
                                  >
                                    <div className="flex items-center justify-between gap-3">
                                      <span className="text-xs font-medium text-foreground">
                                        {run.trigger_source === 'SCHEDULED'
                                          ? 'Scheduled run'
                                          : 'Manual run'}
                                      </span>
                                      <span
                                        className={cn(
                                          'inline-flex items-center border px-2 py-0.5 text-[10px] font-medium',
                                          runT.pill,
                                        )}
                                      >
                                        {runT.label}
                                      </span>
                                    </div>
                                    <div className="mt-1 grid gap-0.5 text-[11px] text-muted-foreground">
                                      <p>Started {formatDateTime(run.started_at)}</p>
                                      <p>
                                        {run.records_fetched} fetched · {run.records_upserted}{' '}
                                        upserted · {run.records_deleted} deleted
                                      </p>
                                      <p>Duration {formatDuration(run.duration_seconds)}</p>
                                    </div>
                                  </div>
                                );
                              })
                            ) : (
                              <p className="border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                                No sync history yet.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
