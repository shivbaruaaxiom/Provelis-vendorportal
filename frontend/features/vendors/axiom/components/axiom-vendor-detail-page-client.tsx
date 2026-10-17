'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { AxiomVendorDetailWorkspace } from '@/components/vendors/axiom-vendor-detail-workspace';
import { useAxiomVendorDetail } from '@/features/vendors/axiom/hooks/use-axiom-vendor-detail';
import { formatVendorDate } from '@/lib/vendors';
import {
  type AxiomVendorDetail,
  type AxiomVendorTerm,
} from '@/features/vendors/axiom/types';

interface AxiomVendorDetailPageClientProps {
  vendorId: string;
  initialVendor?: AxiomVendorDetail | null;
  initialError?: string | null;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : null;
}

const STATUS_PILL =
  'inline-flex items-center gap-1.5 border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider';

function StatusBadge({ status }: { status: string }) {
  const isActive = status === 'ACTIVE';
  return (
    <span
      className={`${STATUS_PILL} ${
        isActive
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
          : 'border-destructive/30 bg-destructive/10 text-destructive'
      }`}
    >
      <span className={`inline-block size-1.5 ${isActive ? 'bg-emerald-500' : 'bg-destructive'}`} />
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </span>
  );
}

function QbStatusPill({ active }: { active: boolean | null }) {
  const label =
    active === null ? 'QB Unknown' : active ? 'QB Active' : 'QB Inactive';
  return (
    <span
      className={`${STATUS_PILL} ${
        active === false
          ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400'
          : 'border-border bg-muted text-muted-foreground'
      }`}
    >
      {label}
    </span>
  );
}

function humanizeLabel(value: string | null) {
  if (!value) return '—';
  return value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function humanizePayoutPolicy(policy: string | null) {
  if (!policy) {
    return 'Not configured';
  }

  const map: Record<string, string> = {
    ALL_OR_NOTHING: 'All or Nothing',
    PARTIAL_ALLOWED: 'Partial Allowed',
  };
  return map[policy] || policy.replace(/_/g, ' ');
}

function formatTermsSummary(term: AxiomVendorTerm) {
  if (term.payment_terms_text) {
    return term.payment_terms_text;
  }
  if (term.payment_terms_days !== null) {
    return `Net ${term.payment_terms_days}`;
  }
  return 'Not configured';
}

function getDisplayTerms(vendor: AxiomVendorDetail) {
  if (vendor.payment_terms_text) {
    return vendor.payment_terms_text;
  }

  const prioritizedTerm =
    vendor.terms.find((term) => term.is_active) ??
    vendor.terms.find((term) => term.is_default) ??
    vendor.terms[0];

  return prioritizedTerm ? formatTermsSummary(prioritizedTerm) : 'Not configured';
}

export function AxiomVendorDetailPageClient({
  vendorId,
  initialVendor = null,
  initialError = null,
}: AxiomVendorDetailPageClientProps) {
  const {
    data: vendor = initialVendor,
    error,
    isFetchedAfterMount,
    isPending,
    isFetching,
  } = useAxiomVendorDetail(vendorId, initialVendor);
  const errorMessage = getErrorMessage(error) ?? (isFetchedAfterMount ? null : initialError);

  if (isPending && !vendor) {
    return <Card className="p-6 text-sm text-muted-foreground">Loading vendor...</Card>;
  }

  if (!vendor) {
    return (
      <div className="space-y-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/axiom/vendors">
            <ArrowLeft className="mr-1.5 size-4" />
            Vendor maintenance
          </Link>
        </Button>
        <Card className="p-6 text-sm text-destructive">
          {errorMessage || 'Vendor not found.'}
        </Card>
      </div>
    );
  }

  const displayTerms = getDisplayTerms(vendor);
  const facts: { label: string; value: string; muted?: boolean }[] = [
    {
      label: 'Vendor users',
      value: `${vendor.user_count} total · ${vendor.active_user_count} active`,
    },
    { label: 'Email', value: vendor.qb_primary_email || 'No email', muted: !vendor.qb_primary_email },
    { label: 'Phone', value: vendor.qb_primary_phone || 'No phone', muted: !vendor.qb_primary_phone },
    { label: 'Company', value: vendor.qb_company_name || '—', muted: !vendor.qb_company_name },
    {
      label: 'Display name',
      value: vendor.qb_display_name || '—',
      muted: !vendor.qb_display_name,
    },
    { label: 'QB vendor ID', value: vendor.qb_vendor_id || 'Not linked', muted: !vendor.qb_vendor_id },
    { label: 'Environment', value: humanizeLabel(vendor.qb_environment) },
    { label: 'Payment terms', value: displayTerms, muted: displayTerms === 'Not configured' },
    {
      label: 'Payout policy',
      value: humanizePayoutPolicy(vendor.payout_policy),
      muted: !vendor.payout_policy,
    },
    { label: 'Currency', value: vendor.currency_code || 'Not configured', muted: !vendor.currency_code },
    { label: 'Created', value: formatVendorDate(vendor.created_at) },
    { label: 'Last updated', value: formatVendorDate(vendor.updated_at) },
  ];

  return (
    <div className="space-y-3">
      {/* Static header row — normal flow, nothing sticky or pulled by negative
       * margins, so it can never clip or overlap the content below it. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Link
            href="/axiom/vendors"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" />
            Vendors
          </Link>
          <span className="h-4 w-px bg-border" aria-hidden="true" />
          <h1 className="ax-display truncate text-lg text-foreground">
            {vendor.vendor_name}
          </h1>
          <StatusBadge status={vendor.status} />
          <QbStatusPill active={vendor.qb_active} />
        </div>
        {isFetching ? <p className="ax-label">Refreshing</p> : null}
      </div>

      {/* Dense fact strip — replaces the oversized stat panels */}
      <Card className="overflow-hidden p-0">
        <dl className="grid grid-cols-2 gap-px bg-border/60 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {facts.map((fact) => (
            <div key={fact.label} className="bg-card px-3 py-2">
              <dt className="ax-label">{fact.label}</dt>
              <dd
                className={`mt-1 truncate text-sm ${
                  fact.muted
                    ? 'italic text-muted-foreground/60'
                    : 'font-medium text-foreground'
                }`}
                title={fact.value}
              >
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
      </Card>

      <AxiomVendorDetailWorkspace vendor={vendor} />
    </div>
  );
}
