'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Database,
  Hash,
  LoaderCircle,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ServerCog,
  ShieldAlert,
  TimerReset,
  Zap,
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';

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

const ENTITY_PALETTE: Record<string, string> = {
  vendors: 'bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
  workers: 'bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  purchase_orders:
    'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  bills: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
};

function entityPalette(key: string) {
  return (
    ENTITY_PALETTE[key] ??
    'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
  );
}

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
        pill: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-400',
        dot: 'bg-emerald-500',
      };
    case 'FAILED':
      return {
        label: 'Failed',
        pill: 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-400',
        dot: 'bg-red-500',
      };
    case 'RUNNING':
      return {
        label: 'Running',
        pill: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-400',
        dot: 'bg-sky-500',
      };
    default:
      return {
        label: 'Idle',
        pill: 'border-border bg-muted text-muted-foreground',
        dot: 'bg-muted-foreground',
      };
  }
}

function schedulerLabel(monitor: QuickbooksSyncMonitorResponse | null) {
  if (!monitor) return 'Unknown';
  const s = monitor.scheduler;
  if (!s.enabled) return 'Disabled';
  if (s.running) return 'Running';
  if (s.paused) return 'Paused';
  return 'Stopped';
}

function schedulerTone(monitor: QuickbooksSyncMonitorResponse | null) {
  if (!monitor) {
    return 'border-border bg-muted text-muted-foreground';
  }
  const s = monitor.scheduler;
  if (!s.enabled) {
    return 'border-border bg-muted text-muted-foreground';
  }
  if (s.running) {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-400';
  }
  return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-400';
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
      const response = await fetch('/api/axiom/quickbooks/monitor', {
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
  const schedulerPaused = monitor?.scheduler.paused ?? false;
  const schedulerRunning = monitor?.scheduler.running ?? false;
  const schedulerCanStart = monitor?.scheduler.can_start ?? schedulerConfigured;

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">
            QuickBooks Operations
          </p>
          <h1 className="mt-2 text-3xl font-semibold text-foreground">
            Sync Monitor
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            This screen is internal to Axiom. Auto-sync runs every hour while it
            is running, and manual sync can be triggered per entity at any time.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 self-start">
          {schedulerRunning ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="destructive"
                  className="gap-2"
                  disabled={isTogglingScheduler}
                >
                  {isTogglingScheduler ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <PauseCircle className="size-4" />
                  )}
                  Stop Auto-Sync
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Stop QuickBooks auto-sync?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Scheduled QuickBooks sync jobs will not run again until you
                    start auto-sync. Any sync already in progress may finish.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-white hover:bg-destructive/90"
                    onClick={() => void toggleScheduler('stop')}
                  >
                    Stop Auto-Sync
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : (
            <Button
              className="gap-2"
              disabled={isTogglingScheduler || !schedulerCanStart}
              onClick={() => void toggleScheduler('start')}
            >
              {isTogglingScheduler ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <PlayCircle className="size-4" />
              )}
              Start Auto-Sync
            </Button>
          )}
          <Button
            variant="outline"
            className="gap-2"
            disabled={isRefreshing}
            onClick={() => void loadMonitor()}
          >
            {isRefreshing ? (
              <>
                <LoaderCircle className="size-4 animate-spin" />
                Refreshing...
              </>
            ) : (
              <>
                <RefreshCw className="size-4" />
                Refresh Status
              </>
            )}
          </Button>
        </div>
      </section>

      {isLoading ? (
        <Card className="flex items-center gap-3 p-6 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" />
          Loading QuickBooks sync monitor...
        </Card>
      ) : !monitor ? (
        <Card className="flex items-center gap-3 p-6 text-sm text-muted-foreground">
          <AlertCircle className="size-4" />
          Sync monitor data is not available right now.
        </Card>
      ) : (
        <>
          {/* Top status strip — system overview */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
                System status
              </p>
              <div className="h-px flex-1 bg-border/60" />
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
            {/* Scheduler */}
            <Card className="relative overflow-hidden border-sky-200/60 bg-gradient-to-br from-sky-50/80 via-background to-background p-0 shadow-sm dark:border-sky-900/40 dark:from-sky-950/30">
              <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-sky-400 to-sky-500/40" />
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 items-center justify-center rounded-lg bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                    <ServerCog className="size-4" />
                  </div>
                  <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-muted-foreground">
                    Scheduler
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${schedulerTone(monitor)}`}
                >
                  <span className="inline-block size-1.5 rounded-full bg-current opacity-80" />
                  {schedulerLabel(monitor)}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-3 px-5 pb-4">
                <HeroStat
                  label="Next run"
                  value={formatDateTime(monitor.scheduler.next_run_at)}
                />
                <HeroStat
                  label="Countdown"
                  value={formatCountdown(now, monitor.scheduler.next_run_at)}
                  valueClassName="tabular-nums text-sky-700 dark:text-sky-300 font-semibold"
                />
                <HeroStat
                  label="Status"
                  value={
                    schedulerRunning
                      ? 'Auto-sync active'
                      : schedulerPaused
                        ? 'Paused until manually started'
                        : 'Auto-sync stopped'
                  }
                />
                <HeroStat
                  label="Minute mark"
                  value={`:${String(monitor.scheduler.minute).padStart(2, '0')}`}
                  valueClassName="tabular-nums"
                />
              </dl>
            </Card>

            {/* Connection */}
            <Card className="relative overflow-hidden border-emerald-200/60 bg-gradient-to-br from-emerald-50/80 via-background to-background p-0 shadow-sm dark:border-emerald-900/40 dark:from-emerald-950/30">
              <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-emerald-400 to-emerald-500/40" />
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <CheckCircle2 className="size-4" />
                  </div>
                  <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-muted-foreground">
                    QuickBooks Connection
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                    monitor.connection
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-400'
                      : 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-400'
                  }`}
                >
                  <span className="inline-block size-1.5 rounded-full bg-current opacity-80" />
                  {monitor.connection ? 'Connected' : 'Disconnected'}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-3 px-5 pb-4">
                <HeroStat
                  icon={<Building2 className="size-3" />}
                  label="Environment"
                  value={monitor.connection?.environment ?? 'N/A'}
                  valueClassName="capitalize"
                />
                <HeroStat
                  icon={<Hash className="size-3" />}
                  label="Realm ID"
                  value={monitor.connection?.realm_id ?? 'N/A'}
                  valueClassName="tabular-nums truncate"
                />
                <div className="col-span-2">
                  <HeroStat
                    icon={<Clock3 className="size-3" />}
                    label="Connected at"
                    value={formatDateTime(monitor.connection?.connected_at ?? null)}
                  />
                </div>
              </dl>
            </Card>

            {/* Coverage */}
            <Card className="relative overflow-hidden border-violet-200/60 bg-gradient-to-br from-violet-50/80 via-background to-background p-0 shadow-sm dark:border-violet-900/40 dark:from-violet-950/30">
              <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-violet-400 to-violet-500/40" />
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 items-center justify-center rounded-lg bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300">
                    <TimerReset className="size-4" />
                  </div>
                  <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-muted-foreground">
                    Coverage
                  </p>
                </div>
                <span className="inline-flex items-center rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-400">
                  {monitor.scheduler.entities.length} scheduled
                </span>
              </div>
              <div className="space-y-3 px-5 pb-4">
                <div className="flex flex-wrap gap-1.5">
                  {monitor.entities.map((entity) => {
                    const isScheduled = entity.scheduled;
                    return (
                      <Badge
                        key={entity.entity_key}
                        variant="secondary"
                        className={
                          isScheduled
                            ? 'border-violet-200 bg-white text-violet-700 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-400'
                            : 'border-border bg-muted text-muted-foreground'
                        }
                      >
                        {entity.label}
                      </Badge>
                    );
                  })}
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Manual sync is available on each entity card. Auto-sync uses
                  the backend scheduler and records scheduled vs manual runs
                  separately.
                </p>
              </div>
            </Card>
            </div>
          </section>

          {!monitor.connection && (
            <Card className="border-amber-500/30 bg-amber-500/5 p-5">
              <div className="flex items-start gap-3 text-sm text-amber-900 dark:text-amber-200">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-medium">QuickBooks is not connected.</p>
                  <p className="mt-1 text-amber-800/80 dark:text-amber-200/80">
                    The scheduler can still count down, but sync runs will fail
                    until the QuickBooks integration is connected and healthy.
                  </p>
                </div>
              </div>
            </Card>
          )}

          {/* Entity cards */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
                Sync entities
              </p>
              <div className="h-px flex-1 bg-border/60" />
              <p className="text-[11px] text-muted-foreground">
                {monitor.entities.length} total
              </p>
            </div>
            <div className="grid gap-4 xl:grid-cols-2 2xl:grid-cols-3">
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
                <Card
                  key={entity.entity_key}
                  className="overflow-hidden p-0"
                >
                  {/* Header */}
                  <div className="flex items-start justify-between gap-3 border-b border-border/60 bg-muted/30 px-5 py-4">
                    <div className="flex items-start gap-3">
                      <div
                        className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${entityPalette(entity.entity_key)}`}
                      >
                        <Database className="size-4" />
                      </div>
                      <div>
                        <p className="text-base font-semibold text-foreground">
                          {entity.label}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {entity.scheduled
                            ? schedulerRunning
                              ? 'Hourly auto-sync enabled'
                              : 'Auto-sync paused'
                            : 'Manual sync only'}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${tone.pill}`}
                    >
                      <span
                        className={`inline-block size-1.5 rounded-full ${tone.dot} ${isRunning ? 'animate-pulse' : ''}`}
                      />
                      {tone.label}
                    </span>
                  </div>

                  {/* Next run banner */}
                  <div className="flex items-center justify-between gap-3 border-b border-border/40 bg-background px-5 py-3">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Clock3 className="size-3.5" />
                      <span>Next sync</span>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold tabular-nums text-foreground">
                        {nextRunCountdown}
                      </p>
                      {entity.scheduled && schedulerRunning && entity.next_run_at && (
                        <p className="text-[11px] text-muted-foreground">
                          {formatDateTime(entity.next_run_at)}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Stats grid (always visible) */}
                  <dl className="grid grid-cols-2 gap-px border-b border-border/40 bg-border/40">
                    <SummaryItem
                      label="Last success"
                      value={formatDateTime(entity.last_successful_sync_at)}
                    />
                    <SummaryItem
                      label="Last duration"
                      value={formatDuration(latest?.duration_seconds ?? null)}
                      valueClassName="tabular-nums"
                    />
                  </dl>
                  <dl className="grid grid-cols-3 gap-px border-b border-border/40 bg-border/40">
                    <NumberStat
                      label="Fetched"
                      value={latest?.records_fetched ?? 0}
                    />
                    <NumberStat
                      label="Upserted"
                      value={latest?.records_upserted ?? 0}
                    />
                    <NumberStat
                      label="Deleted"
                      value={latest?.records_deleted ?? 0}
                    />
                  </dl>

                  {/* Sync button + error */}
                  <div className="space-y-3 px-5 py-4">
                    <div className="flex items-start justify-between gap-3 rounded-lg border border-border/60 bg-muted/30 px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-foreground">
                          Full sync
                        </p>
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
                        Sync in progress...
                      </Button>
                    ) : (
                      <QuickbooksSyncButton
                        endpoint={SYNC_ENDPOINTS[entity.entity_key]}
                        idleLabel={`${fullSyncByEntity[entity.entity_key] ? 'Full sync' : 'Sync'} ${entity.label}`}
                        loadingLabel="Syncing..."
                        successLabel={`${entity.label} sync completed`}
                        fullSync={fullSyncByEntity[entity.entity_key] ?? false}
                        className="w-full"
                        onSuccess={async () => {
                          await loadMonitor(false);
                        }}
                      />
                    )}

                    {entity.last_error && (
                      <div className="rounded-lg border border-red-200 bg-red-50/60 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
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
                        className="flex w-full items-center justify-between rounded-lg px-1 py-1.5 text-left transition-colors hover:bg-muted/40"
                        onClick={() =>
                          setExpandedRuns((prev) => ({
                            ...prev,
                            [entity.entity_key]: !runsOpen,
                          }))
                        }
                      >
                        <div className="flex items-center gap-2">
                          <Zap className="size-3.5 text-muted-foreground/70" />
                          <span className="text-sm font-medium text-foreground">
                            Recent runs
                          </span>
                          {entity.recent_runs.length > 0 && (
                            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {entity.recent_runs.length}
                            </span>
                          )}
                        </div>
                        <ChevronDown
                          className={`size-4 shrink-0 text-muted-foreground transition-transform duration-300 ${runsOpen ? 'rotate-180' : ''}`}
                        />
                      </button>
                      <div
                        className="grid transition-[grid-template-rows] duration-300 ease-in-out"
                        style={{
                          gridTemplateRows: runsOpen ? '1fr' : '0fr',
                        }}
                      >
                        <div className="overflow-hidden">
                          <div className="space-y-2 pt-2">
                            {entity.recent_runs.length > 0 ? (
                              entity.recent_runs.map((run) => {
                                const runT = statusTone(run.status);
                                return (
                                  <div
                                    key={run.sync_run_id}
                                    className="rounded-lg border border-border/60 bg-background p-3 text-sm"
                                  >
                                    <div className="flex items-center justify-between gap-3">
                                      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                                        <span
                                          className={`inline-block size-1.5 rounded-full ${runT.dot}`}
                                        />
                                        {run.trigger_source === 'SCHEDULED'
                                          ? 'Scheduled run'
                                          : 'Manual run'}
                                      </div>
                                      <span
                                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${runT.pill}`}
                                      >
                                        {runT.label}
                                      </span>
                                    </div>
                                    <div className="mt-2 grid gap-0.5 text-[11px] text-muted-foreground">
                                      <p>
                                        Started {formatDateTime(run.started_at)}
                                      </p>
                                      <p>
                                        {run.records_fetched} fetched ·{' '}
                                        {run.records_upserted} upserted ·{' '}
                                        {run.records_deleted} deleted
                                      </p>
                                      <p>
                                        Duration{' '}
                                        {formatDuration(run.duration_seconds)}
                                      </p>
                                    </div>
                                  </div>
                                );
                              })
                            ) : (
                              <div className="rounded-lg border border-dashed border-border/60 p-4 text-center text-xs text-muted-foreground">
                                No sync history yet.
                              </div>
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
          </section>
        </>
      )}
    </div>
  );
}

function HeroStat({
  icon,
  label,
  value,
  valueClassName,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="rounded-lg bg-background/70 p-3 backdrop-blur-sm dark:bg-background/40">
      <p className="inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground/70">
        {icon}
        {label}
      </p>
      <p
        className={`mt-0.5 text-sm font-medium text-foreground ${valueClassName ?? ''}`}
      >
        {value}
      </p>
    </div>
  );
}

function SummaryItem({
  icon,
  label,
  value,
  valueClassName,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="flex flex-col gap-0.5 bg-background px-5 py-3">
      <dt className="inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
        {icon}
        {label}
      </dt>
      <dd
        className={`text-sm font-medium text-foreground ${valueClassName ?? ''}`}
      >
        {value}
      </dd>
    </div>
  );
}

function NumberStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col items-center gap-0.5 bg-background px-3 py-3 text-center">
      <dt className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
        {label}
      </dt>
      <dd className="text-lg font-semibold tabular-nums text-foreground">
        {value}
      </dd>
    </div>
  );
}
