'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ShieldCheck, ShieldX } from 'lucide-react';

interface QuickbooksConnectionResponse {
  refresh_token_expires_at: string | null;
  access_token_expires_at: string;
  is_active: boolean;
}

interface QuickbooksStatusResponse {
  connected: boolean;
  connection: QuickbooksConnectionResponse | null;
}

interface Remaining {
  totalMs: number;
  days: number;
  hours: number;
  minutes: number;
}

function diff(target: Date): Remaining {
  const totalMs = target.getTime() - Date.now();
  const clamped = Math.max(totalMs, 0);
  const days = Math.floor(clamped / 86_400_000);
  const hours = Math.floor((clamped % 86_400_000) / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  return { totalMs, days, hours, minutes };
}

function formatCompact(r: Remaining): string {
  if (r.totalMs <= 0) return 'expired';
  if (r.days > 0) return `${r.days}d ${r.hours}h`;
  if (r.hours > 0) return `${r.hours}h ${r.minutes}m`;
  return `${r.minutes}m`;
}

export function QuickbooksProductionExpiryIndicator() {
  const [connection, setConnection] = useState<QuickbooksConnectionResponse | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [, setNow] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch(
          '/api/internal/quickbooks/status?environment=production',
          { headers: { Accept: 'application/json' } }
        );
        if (!res.ok) return;
        const payload = (await res.json()) as QuickbooksStatusResponse;
        if (!cancelled) setConnection(payload.connection);
      } catch {
        // silent — the integrations page surfaces load errors
      } finally {
        if (!cancelled) setLoaded(true);
      }
    }
    void load();
    const reload = window.setInterval(load, 5 * 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(reload);
    };
  }, []);

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(tick);
  }, []);

  if (!loaded) return null;

  const refreshTarget =
    connection?.is_active && connection.refresh_token_expires_at
      ? new Date(connection.refresh_token_expires_at)
      : null;
  const remaining = refreshTarget ? diff(refreshTarget) : null;

  let tone: 'ok' | 'warn' | 'critical' | 'expired' | 'disconnected';
  if (!connection || !connection.is_active) tone = 'disconnected';
  else if (!remaining) tone = 'warn';
  else if (remaining.totalMs <= 0) tone = 'expired';
  else if (remaining.days < 7) tone = 'critical';
  else if (remaining.days < 21) tone = 'warn';
  else tone = 'ok';

  const toneStyles: Record<typeof tone, string> = {
    ok: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
    warn: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400',
    critical: 'border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-400 animate-pulse',
    expired: 'border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-400 animate-pulse',
    disconnected: 'border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-400',
  };

  const Icon =
    tone === 'ok' ? ShieldCheck : tone === 'disconnected' || tone === 'expired' ? ShieldX : AlertTriangle;

  let label: string;
  if (tone === 'disconnected') label = 'QB Prod: disconnected';
  else if (tone === 'expired') label = 'QB Prod: expired';
  else if (remaining) label = `QB Prod: ${formatCompact(remaining)}`;
  else label = 'QB Prod: no expiry';

  const tooltip = refreshTarget
    ? `QuickBooks Production refresh token expires ${refreshTarget.toLocaleString()}`
    : tone === 'disconnected'
      ? 'QuickBooks Production is not connected — syncs will fail until reconnected.'
      : 'QuickBooks Production refresh token has no expiry on record.';

  return (
    <Link
      href="/axiom/integrations"
      title={tooltip}
      aria-label={tooltip}
      className={`hidden md:inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-80 ${toneStyles[tone]}`}
    >
      <Icon className="h-3.5 w-3.5" />
      <span>{label}</span>
    </Link>
  );
}
