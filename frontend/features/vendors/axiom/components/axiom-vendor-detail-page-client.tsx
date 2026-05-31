'use client';

import Link from 'next/link';
import { ArrowLeft, Mail, Phone } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AxiomVendorDetailWorkspace } from '@/components/vendors/axiom-vendor-detail-workspace';
import { useAxiomVendorDetail } from '@/features/vendors/axiom/hooks/use-axiom-vendor-detail';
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

function StatusBadge({ status }: { status: string }) {
  const isActive = status === 'ACTIVE';
  return (
    <Badge
      className={
        isActive
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-400'
          : 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-400'
      }
    >
      <span className={`mr-1 inline-block size-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-red-500'}`} />
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </Badge>
  );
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

  return (
    <div className="space-y-6">
      <div className="sticky top-0 z-10 -mx-4 -mt-4 bg-background px-4 pb-4 pt-4 md:-mx-6 md:-mt-6 md:px-6 md:pt-6">
        <Link
          href="/axiom/vendors"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Vendor maintenance
        </Link>
        <h1 className="mt-2 text-3xl font-semibold text-foreground">{vendor.vendor_name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          QB Vendor {vendor.qb_vendor_id ?? 'Not linked'}
        </p>
        {isFetching ? (
          <p className="mt-2 text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
            Refreshing
          </p>
        ) : null}
      </div>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card className="gap-4 py-5">
          <CardHeader className="pb-0 pt-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">Status</CardTitle>
          </CardHeader>
          <CardContent className="flex items-center gap-2">
            <StatusBadge status={vendor.status} />
            <Badge variant="outline">
              QB {vendor.qb_active === null ? 'Unknown' : vendor.qb_active ? 'Active' : 'Inactive'}
            </Badge>
          </CardContent>
        </Card>

        <Card className="gap-4 py-5">
          <CardHeader className="pb-0 pt-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">Vendor users</CardTitle>
          </CardHeader>
          <CardContent className="flex items-baseline gap-2">
            <span className="text-3xl font-semibold text-foreground">{vendor.user_count}</span>
            <span className="text-sm text-muted-foreground">
              {vendor.active_user_count} active
            </span>
          </CardContent>
        </Card>

        <Card className="gap-4 py-5">
          <CardHeader className="pb-0 pt-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">Contact</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm">
              <Mail className="size-3.5 text-muted-foreground/60" />
              <span className={vendor.qb_primary_email ? 'text-foreground' : 'italic text-muted-foreground/60'}>
                {vendor.qb_primary_email || 'No email'}
              </span>
            </div>
            <div className="flex items-center gap-2 text-sm">
              <Phone className="size-3.5 text-muted-foreground/60" />
              <span className={vendor.qb_primary_phone ? 'text-foreground' : 'italic text-muted-foreground/60'}>
                {vendor.qb_primary_phone || 'No phone'}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="gap-4 py-5">
          <CardHeader className="pb-0 pt-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">Billing profile</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Payment terms</span>
              <span className={getDisplayTerms(vendor) !== 'Not configured' ? 'text-right text-foreground' : 'italic text-muted-foreground/60'}>
                {getDisplayTerms(vendor)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Payout policy</span>
              <span className={vendor.payout_policy ? 'text-right text-foreground' : 'italic text-muted-foreground/60'}>
                {humanizePayoutPolicy(vendor.payout_policy)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Currency</span>
              <span className={vendor.currency_code ? 'text-right text-foreground' : 'italic text-muted-foreground/60'}>
                {vendor.currency_code || 'Not configured'}
              </span>
            </div>
          </CardContent>
        </Card>
      </section>

      <AxiomVendorDetailWorkspace vendor={vendor} />
    </div>
  );
}
