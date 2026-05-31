'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Building2,
  Calendar,
  ChevronDown,
  ChevronRight,
  CircleDot,
  CreditCard,
  FileText,
  Hash,
  Loader2,
  Mail,
  Phone,
  ReceiptText,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from '@/components/ui/tooltip';
import {
  formatVendorDate,
  type AxiomVendorDetail,
  type AxiomVendorListItem,
  type AxiomVendorTerm,
} from '@/lib/vendors';
import { useAxiomVendorDetail } from '@/features/vendors/axiom/hooks/use-axiom-vendor-detail';
import { PaginationFooter } from '@/components/common/PaginationFooter';

function humanizePayoutPolicy(policy: string | null) {
  if (!policy) return 'Not configured';
  const map: Record<string, string> = {
    ALL_OR_NOTHING: 'All or Nothing',
    PARTIAL_ALLOWED: 'Partial Allowed',
  };
  return map[policy] || policy.replace(/_/g, ' ');
}

function humanizeLabel(value: string | null) {
  if (!value) return 'Not configured';
  return value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '?';
}

function vendorAvatarPalette(name: string) {
  const palettes = [
    'bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
    'bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
    'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
    'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300',
    'bg-teal-100 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300',
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return palettes[hash % palettes.length];
}

function formatTermsSummary(term: AxiomVendorTerm) {
  if (term.payment_terms_text) return term.payment_terms_text;
  if (term.payment_terms_days !== null) return `Net ${term.payment_terms_days}`;
  return 'Terms not configured';
}

function formatTermPill(term: AxiomVendorTerm) {
  if (term.payment_terms_days !== null) return `${term.payment_terms_days}`;
  if (term.payment_terms_text) return term.payment_terms_text.slice(0, 3).toUpperCase();
  return '--';
}

function formatEnvironmentLabel(environment: string | null) {
  if (!environment) return 'Unscoped';
  return environment.charAt(0).toUpperCase() + environment.slice(1).toLowerCase();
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
      <span
        className={`mr-1 inline-block size-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-red-500'}`}
      />
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </Badge>
  );
}

function QbStatusChip({ active }: { active: boolean | null }) {
  if (active === null) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
        <CircleDot className="size-2.5" />
        QB Unknown
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
        active
          ? 'bg-muted/60 text-muted-foreground'
          : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
      }`}
    >
      <CircleDot className="size-2.5" />
      QB {active ? 'Active' : 'Inactive'}
    </span>
  );
}

function ContactCell({ vendor }: { vendor: AxiomVendorListItem }) {
  if (!vendor.qb_primary_email && !vendor.qb_primary_phone) {
    return (
      <span className="text-xs italic text-muted-foreground/60">
        No QuickBooks contact
      </span>
    );
  }
  return (
    <div className="space-y-1">
      {vendor.qb_primary_email && (
        <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Mail className="size-3 shrink-0 text-muted-foreground/60" />
          <span className="truncate">{vendor.qb_primary_email}</span>
        </div>
      )}
      {vendor.qb_primary_phone && (
        <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Phone className="size-3 shrink-0 text-muted-foreground/60" />
          <span>{vendor.qb_primary_phone}</span>
        </div>
      )}
    </div>
  );
}

function UserCountCell({ total, active }: { total: number; active: number }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/30 px-2 py-0.5 text-xs">
          <Users className="size-3 text-muted-foreground/70" />
          <span className="font-semibold text-foreground">{total}</span>
          {total > 0 && (
            <span className="text-[10px] text-muted-foreground">
              · {active}
            </span>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent>
        {total} total users, {active} active
      </TooltipContent>
    </Tooltip>
  );
}

function VendorInfoPanel({
  vendor,
  detail,
}: {
  vendor: AxiomVendorListItem;
  detail: AxiomVendorDetail | undefined;
}) {
  const rows: { label: string; value: string; icon: React.ReactNode }[] = [
    {
      label: 'QuickBooks ID',
      value: vendor.qb_vendor_id ?? 'Not linked',
      icon: <Hash className="size-3.5" />,
    },
    {
      label: 'Environment',
      value: formatEnvironmentLabel(vendor.qb_environment),
      icon: <Building2 className="size-3.5" />,
    },
    {
      label: 'Display name',
      value: vendor.qb_display_name ?? '—',
      icon: <FileText className="size-3.5" />,
    },
    {
      label: 'Company',
      value: vendor.qb_company_name ?? '—',
      icon: <Building2 className="size-3.5" />,
    },
    {
      label: 'Email',
      value: vendor.qb_primary_email ?? '—',
      icon: <Mail className="size-3.5" />,
    },
    {
      label: 'Phone',
      value: vendor.qb_primary_phone ?? '—',
      icon: <Phone className="size-3.5" />,
    },
    {
      label: 'Payout policy',
      value: humanizePayoutPolicy(vendor.payout_policy),
      icon: <CreditCard className="size-3.5" />,
    },
    {
      label: 'Currency',
      value: vendor.currency_code ?? '—',
      icon: <CreditCard className="size-3.5" />,
    },
    {
      label: 'Created',
      value: formatVendorDate(vendor.created_at),
      icon: <Calendar className="size-3.5" />,
    },
    {
      label: 'Last updated',
      value: formatVendorDate(vendor.updated_at),
      icon: <Calendar className="size-3.5" />,
    },
  ];

  const userCount = detail?.users.length ?? vendor.user_count;
  const activeUserCount =
    detail?.users.filter((u) => u.is_active).length ?? vendor.active_user_count;

  return (
    <div className="overflow-hidden rounded-xl border border-border/60 bg-background shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-border/40 bg-muted/30 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Building2 className="size-4" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">
              Vendor information
            </p>
            <p className="text-[11px] text-muted-foreground">
              Core profile synced from QuickBooks
            </p>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-background px-2.5 py-1 text-xs">
          <Users className="size-3.5 text-muted-foreground/70" />
          <span className="font-semibold">{userCount}</span>
          <span className="text-muted-foreground">
            user{userCount === 1 ? '' : 's'}
            {userCount > 0 && ` · ${activeUserCount} active`}
          </span>
        </div>
      </div>
      <dl className="grid grid-cols-1 gap-px bg-border/40 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex flex-col gap-0.5 bg-background px-4 py-3"
          >
            <dt className="inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
              {row.icon}
              {row.label}
            </dt>
            <dd className="truncate text-sm font-medium text-foreground">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function VendorTermsPanel({ terms }: { terms: AxiomVendorTerm[] }) {
  if (terms.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border/60 bg-muted/10 px-6 py-8 text-center">
        <FileText className="size-8 text-muted-foreground/30" />
        <p className="text-sm text-muted-foreground">
          No vendor terms are currently synced from QuickBooks for this vendor.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {terms.map((term) => (
        <div
          key={term.vendor_terms_id}
          className={`overflow-hidden rounded-xl border bg-background shadow-sm transition-colors ${
            term.is_active
              ? 'border-emerald-200/80 dark:border-emerald-800/60'
              : 'border-border/60'
          }`}
        >
          <div
            className={`flex items-center justify-between gap-3 px-4 py-3 ${
              term.is_active
                ? 'bg-emerald-50/50 dark:bg-emerald-950/20'
                : 'bg-muted/30'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <div
                className={`flex size-8 items-center justify-center rounded-lg text-xs font-bold ${
                  term.is_active
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-400'
                    : 'bg-muted text-muted-foreground'
                }`}
              >
                {formatTermPill(term)}
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  {formatTermsSummary(term)}
                </p>
                <p className="text-xs text-muted-foreground">
                  Effective {formatVendorDate(term.effective_from)}
                  {term.effective_to && ` – ${formatVendorDate(term.effective_to)}`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {term.is_active && (
                <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-400">
                  <span className="mr-1 inline-block size-1.5 rounded-full bg-emerald-500" />
                  Active
                </Badge>
              )}
              {term.is_default && (
                <Badge variant="secondary" className="text-xs">
                  Default
                </Badge>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-px border-t border-border/40 bg-border/40 sm:grid-cols-4">
            <div className="bg-background px-4 py-3">
              <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
                Release basis
              </p>
              <p className="mt-0.5 text-sm font-medium text-foreground">
                {humanizeLabel(term.payment_release_basis)}
              </p>
            </div>
            <div className="bg-background px-4 py-3">
              <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
                Billing
              </p>
              <p className="mt-0.5 text-sm font-medium text-foreground">
                {humanizeLabel(term.billing_frequency)}
              </p>
            </div>
            <div className="bg-background px-4 py-3">
              <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
                Payout policy
              </p>
              <p className="mt-0.5 text-sm font-medium text-foreground">
                {humanizePayoutPolicy(term.payout_policy)}
              </p>
            </div>
            <div className="bg-background px-4 py-3">
              <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground/60">
                Currency
              </p>
              <p className="mt-0.5 text-sm font-medium text-foreground">
                {term.currency_code ?? 'Not configured'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/30 bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <FileText className="size-3" />
              {humanizeLabel(term.source)}
            </span>
            {term.contingent_on_client_payment && (
              <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                Contingent on client payment
              </span>
            )}
          </div>

          {term.payment_notes && (
            <div className="border-t border-border/30 bg-amber-50/40 px-4 py-2.5 text-xs text-muted-foreground dark:bg-amber-950/10">
              <span className="font-medium text-foreground/70">Note:</span>{' '}
              {term.payment_notes}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

interface VendorTableProps {
  vendors: AxiomVendorListItem[];
}

const VENDOR_ENVIRONMENT_FILTER_STORAGE_KEY =
  'axiom-vendor-maintenance-environment-filter';

function getInitialEnvironmentFilter() {
  if (typeof window === 'undefined') return 'all';
  return (
    window.localStorage.getItem(VENDOR_ENVIRONMENT_FILTER_STORAGE_KEY) || 'all'
  );
}

const VENDOR_PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;

export default function VendorTable({ vendors }: VendorTableProps) {
  const [search, setSearch] = useState('');
  const [environmentFilter, setEnvironmentFilter] = useState(
    getInitialEnvironmentFilter,
  );
  const [expandedVendorId, setExpandedVendorId] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState<number>(20);
  const [currentPage, setCurrentPage] = useState(1);
  const router = useRouter();
  const {
    data: expandedVendorDetail,
    error: expandedVendorError,
    isPending: isExpandedVendorPending,
    isFetching: isExpandedVendorFetching,
  } = useAxiomVendorDetail(expandedVendorId);

  const environmentOptions = useMemo(() => {
    const options = Array.from(
      new Set(vendors.map((vendor) => vendor.qb_environment ?? 'unscoped')),
    );
    if (environmentFilter !== 'all' && !options.includes(environmentFilter)) {
      options.push(environmentFilter);
    }
    return options.sort((a, b) => {
      if (a === 'production') return -1;
      if (b === 'production') return 1;
      if (a === 'sandbox') return -1;
      if (b === 'sandbox') return 1;
      return a.localeCompare(b);
    });
  }, [vendors, environmentFilter]);

  useEffect(() => {
    window.localStorage.setItem(
      VENDOR_ENVIRONMENT_FILTER_STORAGE_KEY,
      environmentFilter,
    );
  }, [environmentFilter]);

  const filtered = useMemo(
    () =>
      vendors.filter((v) => {
        const vendorEnvironment = v.qb_environment ?? 'unscoped';
        if (
          environmentFilter !== 'all' &&
          vendorEnvironment !== environmentFilter
        ) {
          return false;
        }
        if (!search) return true;
        const q = search.toLowerCase();
        return (
          v.vendor_name.toLowerCase().includes(q) ||
          v.qb_display_name?.toLowerCase().includes(q) ||
          v.qb_company_name?.toLowerCase().includes(q) ||
          v.qb_vendor_id?.toLowerCase().includes(q) ||
          v.qb_primary_email?.toLowerCase().includes(q) ||
          v.qb_primary_phone?.includes(q) ||
          v.status.toLowerCase().includes(q)
        );
      }),
    [vendors, search, environmentFilter],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pageEnd = Math.min(pageStart + pageSize, filtered.length);
  const paginated = filtered.slice(pageStart, pageEnd);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, environmentFilter, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  function getErrorMessage(error: unknown) {
    return error instanceof Error ? error.message : null;
  }

  function handleToggleDetails(vendorId: string) {
    if (expandedVendorId === vendorId) {
      setExpandedVendorId(null);
      return;
    }
    setExpandedVendorId(vendorId);
  }

  return (
    <div className="space-y-4">
      {/* Search & count bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:max-w-2xl sm:flex-row">
          <div className="relative flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search vendors..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={environmentFilter} onValueChange={setEnvironmentFilter}>
            <SelectTrigger
              className="w-full sm:w-44"
              aria-label="Filter vendors by QuickBooks environment"
            >
              <SelectValue placeholder="Environment" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All environments</SelectItem>
              {environmentOptions.map((environment) => (
                <SelectItem key={environment} value={environment}>
                  {formatEnvironmentLabel(environment)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-sm text-muted-foreground">
          {(search || environmentFilter !== 'all') &&
          filtered.length !== vendors.length
            ? `${filtered.length} of ${vendors.length} vendors`
            : `${vendors.length} vendors`}
        </p>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <Card className="flex flex-col items-center justify-center py-12">
          <Building2 className="mb-3 size-10 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">
            {search
              ? 'No vendors match your filters.'
              : 'No vendors found. Run a QuickBooks vendor sync first.'}
          </p>
        </Card>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <Table className="w-full table-fixed">
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="w-[30%] min-w-[230px]">Vendor</TableHead>
                  <TableHead className="w-[100px]">Status</TableHead>
                  <TableHead className="w-[120px]">Payout</TableHead>
                  <TableHead className="min-w-[180px]">Contact</TableHead>
                  <TableHead className="w-[80px]">Users</TableHead>
                  <TableHead className="w-[95px]">Updated</TableHead>
                  <TableHead className="w-[140px] pr-4 text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginated.map((vendor) => {
                  const isExpanded = expandedVendorId === vendor.vendor_id;
                  const detail = isExpanded ? expandedVendorDetail : undefined;
                  const detailError = isExpanded
                    ? getErrorMessage(expandedVendorError)
                    : null;
                  const isLoading =
                    isExpanded &&
                    (isExpandedVendorPending ||
                      (isExpandedVendorFetching && !detail));

                  return (
                    <Fragment key={vendor.vendor_id}>
                      <TableRow
                        className={`cursor-pointer transition-colors ${
                          isExpanded
                            ? 'bg-primary/[0.04] hover:bg-primary/[0.06]'
                            : ''
                        }`}
                        onClick={() =>
                          router.push(`/axiom/vendors/${vendor.vendor_id}`)
                        }
                      >
                        <TableCell className="align-top">
                          <div className="flex items-start gap-3">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className={`mt-0.5 size-7 shrink-0 rounded-full transition-colors ${
                                isExpanded
                                  ? 'bg-primary/10 text-primary hover:bg-primary/20'
                                  : 'text-muted-foreground hover:text-foreground'
                              }`}
                              aria-label={
                                isExpanded
                                  ? `Collapse details for ${vendor.vendor_name}`
                                  : `Expand details for ${vendor.vendor_name}`
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleDetails(vendor.vendor_id);
                              }}
                            >
                              {isLoading ? (
                                <Loader2 className="size-4 animate-spin" />
                              ) : (
                                <ChevronDown
                                  className={`size-4 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                                />
                              )}
                            </Button>
                            <div
                              className={`flex size-9 shrink-0 items-center justify-center rounded-lg text-xs font-semibold ${vendorAvatarPalette(vendor.vendor_name)}`}
                              aria-hidden
                            >
                              {getInitials(vendor.vendor_name)}
                            </div>
                            <div className="min-w-0 space-y-0.5">
                              <p className="truncate font-semibold text-foreground">
                                {vendor.vendor_name}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                <span className="inline-flex items-center gap-1">
                                  <Hash className="size-3" />
                                  {vendor.qb_vendor_id ?? 'Not linked'}
                                </span>
                                <span className="text-muted-foreground/40">
                                  •
                                </span>
                                <span>
                                  {formatEnvironmentLabel(vendor.qb_environment)}
                                </span>
                              </div>
                              {vendor.qb_display_name &&
                                vendor.qb_display_name !== vendor.vendor_name && (
                                  <p className="truncate text-xs text-muted-foreground/70">
                                    {vendor.qb_display_name}
                                  </p>
                                )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="align-top">
                          <div className="flex flex-col items-start gap-1.5">
                            <StatusBadge status={vendor.status} />
                            <QbStatusChip active={vendor.qb_active} />
                          </div>
                        </TableCell>
                        <TableCell className="align-top">
                          <div className="space-y-0.5">
                            <p
                              className={`text-sm font-medium ${
                                vendor.payout_policy
                                  ? 'text-foreground'
                                  : 'italic text-muted-foreground'
                              }`}
                            >
                              {humanizePayoutPolicy(vendor.payout_policy)}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {vendor.currency_code ?? 'Currency not available'}
                            </p>
                          </div>
                        </TableCell>
                        <TableCell className="align-top">
                          <ContactCell vendor={vendor} />
                        </TableCell>
                        <TableCell className="align-top">
                          <UserCountCell
                            total={vendor.user_count}
                            active={vendor.active_user_count}
                          />
                        </TableCell>
                        <TableCell className="align-top text-sm text-muted-foreground">
                          {formatVendorDate(vendor.updated_at)}
                        </TableCell>
                        <TableCell className="pr-4 text-right align-top">
                          <Button
                            asChild
                            size="sm"
                            variant={
                              vendor.user_count > 0 ? 'outline' : 'default'
                            }
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Link href={`/axiom/vendors/${vendor.vendor_id}`}>
                              {vendor.user_count > 0 ? (
                                <>
                                  <Users className="mr-1.5 size-3.5" />
                                  Manage
                                </>
                              ) : (
                                <>
                                  <UserPlus className="mr-1.5 size-3.5" />
                                  Add User
                                </>
                              )}
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                      <tr className="border-b-0" aria-hidden={!isExpanded}>
                        <td colSpan={7} className="p-0">
                          <div
                            className="grid transition-[grid-template-rows,opacity] duration-300 ease-in-out"
                            style={{
                              gridTemplateRows: isExpanded ? '1fr' : '0fr',
                              opacity: isExpanded ? 1 : 0,
                            }}
                          >
                            <div className="overflow-hidden">
                              <div className="border-t border-border/40 bg-gradient-to-b from-muted/30 to-muted/5 px-4 pb-6 pt-4 sm:px-6">
                                <div className="space-y-5">
                                  {/* Section header */}
                                  <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-3">
                                      <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                                        <ReceiptText className="size-4" />
                                      </div>
                                      <div>
                                        <p className="text-sm font-semibold text-foreground">
                                          {vendor.vendor_name}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                          Vendor profile and QuickBooks payment
                                          terms
                                        </p>
                                      </div>
                                    </div>
                                    <Button
                                      asChild
                                      variant="outline"
                                      size="sm"
                                      className="h-8 gap-1 text-xs"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <Link
                                        href={`/axiom/vendors/${vendor.vendor_id}`}
                                      >
                                        Open vendor
                                        <ChevronRight className="size-3.5" />
                                      </Link>
                                    </Button>
                                  </div>

                                  {/* Content */}
                                  {detailError ? (
                                    <div className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
                                      <AlertCircle className="size-4 shrink-0" />
                                      {detailError}
                                    </div>
                                  ) : isLoading && !detail ? (
                                    <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-border/60 bg-background px-4 py-10 text-sm text-muted-foreground">
                                      <Loader2 className="size-4 animate-spin text-primary" />
                                      Loading vendor details...
                                    </div>
                                  ) : (
                                    <div className="grid gap-4 lg:grid-cols-5">
                                      <div className="lg:col-span-2">
                                        <VendorInfoPanel
                                          vendor={vendor}
                                          detail={detail}
                                        />
                                      </div>
                                      <div className="space-y-2 lg:col-span-3">
                                        <div className="flex items-center gap-2 px-1">
                                          <ReceiptText className="size-3.5 text-muted-foreground/70" />
                                          <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                                            Vendor terms
                                          </p>
                                          {(detail?.terms.length ?? 0) > 0 && (
                                            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                              {detail?.terms.length}
                                            </span>
                                          )}
                                        </div>
                                        <VendorTermsPanel
                                          terms={detail?.terms ?? []}
                                        />
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}

      {filtered.length > 0 && (
        <PaginationFooter
          page={safePage}
          totalPages={totalPages}
          pageSize={pageSize}
          totalCount={filtered.length}
          rangeStart={pageStart + 1}
          rangeEnd={pageEnd}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={VENDOR_PAGE_SIZE_OPTIONS}
          itemLabel="vendor"
        />
      )}
    </div>
  );
}
