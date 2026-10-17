'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  LoaderCircle,
  LogOut,
  RefreshCw,
  ShieldCheck,
  TestTube2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface QuickbooksConnectionResponse {
  id: string;
  realm_id: string;
  environment: string;
  scopes: string[] | null;
  connected_by_user_id: string;
  connected_at: string;
  updated_at: string;
  access_token_expires_at: string;
  refresh_token_expires_at: string | null;
  disconnected_at: string | null;
  is_active: boolean;
}

interface QuickbooksStatusResponse {
  connected: boolean;
  connection: QuickbooksConnectionResponse | null;
}

interface QuickbooksAuthorizationUrlResponse {
  authorization_url: string;
}

interface QuickbooksHealthResponse {
  healthy: boolean;
  checked_at: string;
  detail: string;
  error_detail?: string | null;
  company_info?: Record<string, unknown> | null;
  connection?: QuickbooksConnectionResponse | null;
}

const QUICKBOOKS_POPUP_MESSAGE = 'quickbooks-oauth-result';
type QuickbooksEnvironment = 'sandbox' | 'production';

interface QuickbooksIntegrationPanelProps {
  environment?: QuickbooksEnvironment;
  title?: string;
  description?: string;
}

function formatDateTime(value: string | null) {
  if (!value) return 'N/A';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function getPopupFeatures() {
  const width = 640;
  const height = 760;
  const left = window.screenX + (window.outerWidth - width) / 2;
  const top = window.screenY + (window.outerHeight - height) / 2;

  return `popup=yes,width=${width},height=${height},left=${Math.max(left, 0)},top=${Math.max(top, 0)}`;
}

function getCompanyName(companyInfo: Record<string, unknown> | null | undefined): string | null {
  if (!companyInfo) return null;
  const inner = companyInfo['CompanyInfo'] as Record<string, unknown> | undefined;
  if (inner?.CompanyName) return String(inner.CompanyName);
  if (companyInfo['CompanyName']) return String(companyInfo['CompanyName']);
  return null;
}

async function fetchProxyJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });

  const payload = (await response.json()) as T | { detail?: string };
  if (!response.ok) {
    throw new Error((payload as { detail?: string }).detail || 'Request failed.');
  }

  return payload as T;
}

export function QuickbooksIntegrationPanel({
  environment = 'sandbox',
  title,
}: QuickbooksIntegrationPanelProps) {
  const [status, setStatus] = useState<QuickbooksStatusResponse | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [healthResult, setHealthResult] = useState<QuickbooksHealthResponse | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);
  const popupRef = useRef<Window | null>(null);
  const popupPollRef = useRef<number | null>(null);

  const isConnected = Boolean(status?.connected && status.connection);
  const environmentLabel = environment === 'production' ? 'Production' : 'Sandbox';
  const cardTitle = title ?? `QuickBooks ${environmentLabel}`;
  const environmentQuery = `environment=${encodeURIComponent(environment)}`;

  const isProduction = environment === 'production';
  const envAccent = isProduction
    ? {
        chipClass:
          'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400',
        EnvIcon: ShieldCheck,
      }
    : {
        chipClass:
          'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400',
        EnvIcon: TestTube2,
      };

  const connectionChipClass = isConnected
    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400'
    : 'border-border bg-muted text-muted-foreground';

  const accessExpiry = useMemo(() => {
    if (!status?.connection?.access_token_expires_at) return null;
    const expiresAt = new Date(
      status.connection.access_token_expires_at,
    ).getTime();
    const now = Date.now();
    const totalLifetimeMs = 60 * 60 * 1000; // QBO access tokens are 1h
    const remainingMs = expiresAt - now;
    if (Number.isNaN(expiresAt)) return null;
    const ratio = Math.max(0, Math.min(1, remainingMs / totalLifetimeMs));
    return {
      remainingMs,
      ratio,
      isExpired: remainingMs <= 0,
    };
  }, [status?.connection?.access_token_expires_at]);

  function formatTokenRemaining(ms: number) {
    if (ms <= 0) return 'Expired';
    const totalSeconds = Math.floor(ms / 1000);
    if (totalSeconds < 60) return `${totalSeconds}s`;
    const minutes = Math.floor(totalSeconds / 60);
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    const remMinutes = minutes % 60;
    if (hours < 24) return `${hours}h ${remMinutes}m`;
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return `${days}d ${remHours}h`;
  }

  useEffect(() => {
    void loadStatus();
  }, []);

  useEffect(() => {
    return () => {
      if (popupPollRef.current) {
        window.clearInterval(popupPollRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) {
        return;
      }

      const data = (event.data as
        | { type?: string; success?: boolean; error?: string }
        | undefined);
      if (!data || data.type !== QUICKBOOKS_POPUP_MESSAGE) {
        return;
      }

      if (!popupRef.current) {
        return;
      }

      popupRef.current?.close();
      popupRef.current = null;
      if (popupPollRef.current) {
        window.clearInterval(popupPollRef.current);
        popupPollRef.current = null;
      }
      setIsConnecting(false);

      if (data.success) {
        toast.success(`QuickBooks ${environmentLabel} connected successfully.`);
        void loadStatus();
        return;
      }

      toast.error(data.error || `QuickBooks ${environmentLabel} connection failed.`);
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  async function loadStatus() {
    setIsLoadingStatus(true);
    try {
      const payload = await fetchProxyJson<QuickbooksStatusResponse>(
        `/api/internal/quickbooks/status?${environmentQuery}`
      );
      setStatus(payload);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to load QuickBooks status.';
      toast.error(message);
    } finally {
      setIsLoadingStatus(false);
    }
  }

  async function handleConnect() {
    setIsConnecting(true);
    const popup = window.open('', `quickbooks-oauth-${environment}`, getPopupFeatures());
    popupRef.current = popup;

    if (!popup) {
      setIsConnecting(false);
      toast.error('Popup blocked. Allow popups for this site and try again.');
      return;
    }

    popup.document.write(
      '<html><body style="font-family:Segoe UI,sans-serif;padding:24px;background:#0f172a;color:#e2e8f0">Opening QuickBooks consent screen...</body></html>'
    );

    if (popupPollRef.current) {
      window.clearInterval(popupPollRef.current);
    }
    popupPollRef.current = window.setInterval(() => {
      if (!popupRef.current || popupRef.current.closed) {
        if (popupPollRef.current) {
          window.clearInterval(popupPollRef.current);
          popupPollRef.current = null;
        }
        popupRef.current = null;
        setIsConnecting(false);
      }
    }, 500);

    try {
      const payload = await fetchProxyJson<QuickbooksAuthorizationUrlResponse>(
        `/api/internal/quickbooks/connect?${environmentQuery}`
      );
      popup.location.href = payload.authorization_url;
    } catch (error) {
      popup.close();
      popupRef.current = null;
      setIsConnecting(false);
      const message =
        error instanceof Error
          ? error.message
          : `Unable to start the QuickBooks ${environmentLabel} connection.`;
      toast.error(message);
    }
  }

  async function handleRefreshToken() {
    setIsRefreshing(true);
    try {
      const refreshedConnection = await fetchProxyJson<QuickbooksConnectionResponse>(
        `/api/internal/quickbooks/refresh-token?${environmentQuery}`,
        { method: 'POST', body: '{}' }
      );
      setStatus({ connected: true, connection: refreshedConnection });
      setHealthResult(null);
      toast.success(`QuickBooks ${environmentLabel} tokens refreshed successfully.`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to refresh QuickBooks tokens.';
      toast.error(message);
    } finally {
      setIsRefreshing(false);
    }
  }

  async function handleHealthCheck() {
    setIsCheckingHealth(true);
    setHealthResult(null);
    try {
      const result = await fetchProxyJson<QuickbooksHealthResponse>(
        `/api/internal/quickbooks/health?${environmentQuery}`
      );
      setHealthResult(result);
      if (result.connection) {
        setStatus({ connected: true, connection: result.connection });
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to perform health check.';
      toast.error(message);
    } finally {
      setIsCheckingHealth(false);
    }
  }

  async function handleDisconnect() {
    setIsDisconnecting(true);
    try {
      await fetchProxyJson<QuickbooksConnectionResponse>(
        `/api/internal/quickbooks/disconnect?${environmentQuery}`,
        { method: 'POST', body: '{}' }
      );
      setStatus({ connected: false, connection: null });
      setHealthResult(null);
      toast.success(`QuickBooks ${environmentLabel} disconnected successfully.`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to disconnect QuickBooks.';
      toast.error(message);
    } finally {
      setIsDisconnecting(false);
    }
  }

  const EnvIcon = envAccent.EnvIcon;

  const details = isConnected && status?.connection
    ? [
        { label: 'Environment', value: status.connection.environment, mono: false, capitalize: true },
        { label: 'Realm ID', value: status.connection.realm_id, mono: true },
        { label: 'Connected', value: formatDateTime(status.connection.connected_at), mono: false },
        {
          label: 'Refresh token expires',
          value: formatDateTime(status.connection.refresh_token_expires_at),
          mono: false,
        },
      ]
    : [];

  return (
    <Card className="overflow-hidden p-0">
      {/* Header — one line: logo + title | env + connection chips */}
      <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="#2CA01C" aria-hidden>
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1.5 14.5c-2.49 0-4.5-2.01-4.5-4.5s2.01-4.5 4.5-4.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5-1.5.67-1.5 1.5.67 1.5 1.5 1.5 1.5-.67 1.5-1.5.67-1.5 1.5-1.5 1.5.67 1.5 1.5c0 2.49-2.01 4.5-4.5 4.5zm3-1.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5-.67 1.5-1.5-.67-1.5-1.5-1.5-1.5.67-1.5 1.5-.67 1.5-1.5 1.5-1.5-.67-1.5-1.5c0-2.49 2.01-4.5 4.5-4.5s4.5 2.01 4.5 4.5-2.01 4.5-4.5 4.5z" />
          </svg>
          <p className="ax-label truncate text-foreground">{cardTitle}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className={cn('inline-flex items-center gap-1 border px-2 py-0.5 text-[10px] font-medium', envAccent.chipClass)}>
            <EnvIcon className="size-3" />
            {environmentLabel}
          </span>
          <span className={cn('inline-flex items-center border px-2 py-0.5 text-[10px] font-medium', connectionChipClass)}>
            {isConnected ? 'Connected' : 'Not connected'}
          </span>
        </div>
      </div>

      {/* Body */}
      <div className="space-y-3 p-3">
        {isLoadingStatus ? (
          <p className="flex items-center gap-2 border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin text-primary" />
            Checking connection…
          </p>
        ) : isConnected && status?.connection ? (
          <>
            {/* Connection details — dense divided rows */}
            <dl className="divide-y divide-border border border-border text-sm">
              {details.map((row) => (
                <div key={row.label} className="flex items-baseline justify-between gap-3 px-3 py-2">
                  <dt className="ax-label shrink-0 text-muted-foreground">{row.label}</dt>
                  <dd
                    className={cn(
                      'truncate text-right font-medium text-foreground',
                      row.mono && 'font-mono text-xs',
                      row.capitalize && 'capitalize',
                    )}
                    title={row.value}
                  >
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>

            {/* Access token countdown */}
            {accessExpiry && (
              <div className="border border-border bg-background p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="ax-label text-muted-foreground">Access token</span>
                  <span
                    className={cn(
                      'text-sm font-semibold tabular-nums',
                      accessExpiry.isExpired
                        ? 'text-red-600 dark:text-red-400'
                        : accessExpiry.ratio < 0.2
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400',
                    )}
                  >
                    {accessExpiry.isExpired
                      ? 'Expired'
                      : `Expires in ${formatTokenRemaining(accessExpiry.remainingMs)}`}
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden bg-muted" aria-hidden>
                  <div
                    className={cn(
                      'h-full transition-all duration-500',
                      accessExpiry.isExpired
                        ? 'bg-red-500'
                        : accessExpiry.ratio < 0.2
                          ? 'bg-amber-500'
                          : 'bg-emerald-500',
                    )}
                    style={{ width: `${accessExpiry.ratio * 100}%` }}
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  {formatDateTime(status.connection.access_token_expires_at)}
                </p>
              </div>
            )}
          </>
        ) : (
          <p className="border border-border bg-muted/20 px-3 py-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">
              No QuickBooks {environmentLabel.toLowerCase()} connection.
            </span>{' '}
            Connect your QuickBooks account to sync invoices and payments.
          </p>
        )}

        {/* Health check result */}
        {healthResult && (
          <div
            className={cn(
              'border px-3 py-2 text-sm',
              healthResult.healthy
                ? 'border-emerald-200 bg-emerald-50/60 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-red-200 bg-red-50/60 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300',
            )}
          >
            <div className="flex items-start gap-2">
              {healthResult.healthy ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
              ) : (
                <XCircle className="mt-0.5 size-4 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {healthResult.healthy ? 'API reachable' : 'Health check failed'}
                  {healthResult.healthy && getCompanyName(healthResult.company_info) && (
                    <span className="ml-1 font-normal opacity-75">
                      · {getCompanyName(healthResult.company_info)}
                    </span>
                  )}
                </p>
                {healthResult.error_detail && (
                  <p className="mt-1 text-xs opacity-80">{healthResult.error_detail}</p>
                )}
                <p className="mt-1 text-[11px] opacity-60">
                  Checked {formatDateTime(healthResult.checked_at)}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={handleConnect} disabled={isConnecting} className="gap-1.5">
            {isConnecting ? (
              <>
                <LoaderCircle className="size-3.5 animate-spin" />
                Connecting…
              </>
            ) : isConnected ? (
              <>
                <RefreshCw className="size-3.5" />
                Reconnect
              </>
            ) : (
              <>
                <ExternalLink className="size-3.5" />
                Connect
              </>
            )}
          </Button>
          {isConnected && (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={isRefreshing}
                onClick={handleRefreshToken}
                className="gap-1.5"
              >
                {isRefreshing ? (
                  <>
                    <LoaderCircle className="size-3.5 animate-spin" />
                    Refreshing…
                  </>
                ) : (
                  <>
                    <KeyRound className="size-3.5" />
                    Refresh token
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={isCheckingHealth}
                onClick={handleHealthCheck}
                className="gap-1.5"
              >
                {isCheckingHealth ? (
                  <>
                    <LoaderCircle className="size-3.5 animate-spin" />
                    Checking…
                  </>
                ) : (
                  <>
                    <Activity className="size-3.5" />
                    Check health
                  </>
                )}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={isDisconnecting}
                onClick={handleDisconnect}
                className="ml-auto gap-1.5 text-muted-foreground hover:text-destructive"
              >
                {isDisconnecting ? (
                  <>
                    <LoaderCircle className="size-3.5 animate-spin" />
                    Disconnecting…
                  </>
                ) : (
                  <>
                    <LogOut className="size-3.5" />
                    Disconnect
                  </>
                )}
              </Button>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
