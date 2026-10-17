'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import type {
  BillAddress,
  VendorAccount,
  VendorChangeRequestItem,
} from '@/lib/account-changes';

interface VendorAccountClientProps {
  account: VendorAccount;
  requests: VendorChangeRequestItem[];
  loadError?: string | null;
}

const ADDRESS_FIELDS: { key: keyof BillAddress; label: string }[] = [
  { key: 'line1', label: 'Address line 1' },
  { key: 'line2', label: 'Address line 2' },
  { key: 'city', label: 'City' },
  { key: 'state', label: 'State / Province' },
  { key: 'postal_code', label: 'Postal code' },
  { key: 'country', label: 'Country' },
];

function formatAddress(
  addr: BillAddress | Record<string, string | null> | null | undefined
) {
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

/** Square status chip — sharp edges, tone-driven. */
function statusChipClass(status: string) {
  switch (status) {
    case 'APPROVED':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400';
    case 'REJECTED':
      return 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400';
    case 'CANCELLED':
      return 'border-border bg-muted text-muted-foreground';
    default:
      return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400';
  }
}

function formatStatusLabel(status: string) {
  return status
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function VendorAccountClient({
  account,
  requests,
  loadError,
}: VendorAccountClientProps) {
  const router = useRouter();
  const [form, setForm] = useState<BillAddress>(account.bill_address);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const formDisabled =
    !account.linked_to_quickbooks || account.has_pending_bill_address_request;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const response = await fetch(
        '/api/vendor/account/change-requests/bill-address',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bill_address: form }),
        }
      );
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(data.detail ?? 'Could not submit the change request.');
        return;
      }
      router.refresh();
    } catch {
      setError('Could not submit the change request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-3">
      {loadError ? (
        <p className="border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {loadError}
        </p>
      ) : null}

      <div className="grid items-start gap-3 lg:grid-cols-3">
        {/* Main form column */}
        <div className="space-y-3 lg:col-span-2">
          {/* Request a change */}
          <Card className="overflow-hidden p-0">
            <div className="border-b border-border bg-muted/40 px-3 py-2">
              <p className="ax-label text-foreground">Request an address change</p>
            </div>
            <div className="space-y-3 p-3">
              {!account.linked_to_quickbooks ? (
                <p className="border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-400">
                  Your account is not yet linked to our billing system. Please contact support.
                </p>
              ) : account.has_pending_bill_address_request ? (
                <p className="border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-700 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-400">
                  You have a pending address change awaiting Axiom review. You can submit a new one
                  once it is processed.
                </p>
              ) : null}

              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  {ADDRESS_FIELDS.map(({ key, label }) => {
                    const isFullWidth = key === 'line1' || key === 'line2';
                    return (
                      <div
                        key={key}
                        className={cn('space-y-1.5', isFullWidth && 'sm:col-span-2')}
                      >
                        <Label htmlFor={`addr-${key}`} className="ax-label text-muted-foreground">
                          {label}
                        </Label>
                        <Input
                          id={`addr-${key}`}
                          value={form[key] ?? ''}
                          disabled={formDisabled || submitting}
                          onChange={(event) =>
                            setForm((prev) => ({ ...prev, [key]: event.target.value }))
                          }
                        />
                      </div>
                    );
                  })}
                </div>
                {error ? <p className="text-sm text-destructive">{error}</p> : null}
                <Button type="submit" disabled={formDisabled || submitting} className="w-full">
                  {submitting ? 'Submitting…' : 'Submit change request'}
                </Button>
              </form>
            </div>
          </Card>
        </div>

        {/* Sidebar details & history column */}
        <aside className="space-y-3 lg:col-span-1">
          {/* Current details */}
          <Card className="overflow-hidden p-0">
            <div className="border-b border-border bg-muted/40 px-3 py-2">
              <p className="ax-label text-foreground">Billing details</p>
            </div>
            <dl className="divide-y divide-border text-sm">
              <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                <dt className="ax-label shrink-0 text-muted-foreground">Bill-to address</dt>
                <dd className="text-right font-medium text-foreground">
                  {formatAddress(account.bill_address)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                <dt className="ax-label shrink-0 text-muted-foreground">Payment terms</dt>
                <dd className="text-right font-medium text-foreground">
                  {account.payment_terms_text ?? 'Not set'}
                </dd>
              </div>
            </dl>
            <p className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
              To change payment terms, raise a support ticket for now.
            </p>
          </Card>

          {/* History */}
          <Card className="overflow-hidden p-0">
            <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
              <p className="ax-label text-foreground">Change request history</p>
              {requests.length > 0 && (
                <span className="text-[11px] tabular-nums text-muted-foreground">{requests.length}</span>
              )}
            </div>
            {requests.length === 0 ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">No change requests yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {requests.map((request) => (
                  <li key={request.change_request_id} className="px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-foreground">Bill-to address change</p>
                      <span
                        className={cn(
                          'inline-flex items-center border px-2 py-0.5 text-[10px] font-medium',
                          statusChipClass(request.status),
                        )}
                      >
                        {formatStatusLabel(request.status)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Proposed: {formatAddress(request.proposed_value)}
                    </p>
                    {request.review_note ? (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Note: {request.review_note}
                      </p>
                    ) : null}
                    <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground/60">
                      Requested {new Date(request.requested_at).toLocaleString()}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </aside>
      </div>
    </div>
  );
}
