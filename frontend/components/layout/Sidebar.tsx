'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  BarChart3,
  Bell,
  Braces,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileSearch,
  FileSignature,
  Inbox,
  LayoutDashboard,
  LifeBuoy,
  Link2,
  MessageSquare,
  RefreshCcw,
  Receipt,
  ReceiptText,
  Radar,
  Send,
  ShieldCheck,
  Target,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ProvelisLogo } from '@/components/common/ProvelisLogo';
import { type PortalRole } from '@/lib/session';
import { useNotifications } from '@/lib/notifications-context';

interface SidebarProps {
  userRole: PortalRole;
  isOpen?: boolean;
  onClose?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  description: string;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const navigation: Record<PortalRole, NavSection[]> = {
  vendor: [
    {
      title: 'Overview',
      items: [
        { label: 'Dashboard', href: '/vendor/dashboard', icon: LayoutDashboard, description: 'Overview & activity' },
        { label: 'Candidates', href: '/vendor/workers', icon: Users, description: 'Assigned workers' },
      ],
    },
    {
      title: 'Billing',
      items: [
        { label: 'Create Invoice', href: '/vendor/create-invoice', icon: ReceiptText, description: 'Bill approved timesheets' },
        { label: 'Invoice Status', href: '/vendor/invoice-status', icon: ClipboardList, description: 'Track submissions' },
      ],
    },
    {
      title: 'Compliance',
      items: [
        { label: 'Compliance Documents', href: '/vendor/compliance-documents', icon: ShieldCheck, description: 'Files & expiry dates' },
        { label: 'Agreements', href: '/vendor/agreements', icon: FileSignature, description: 'Sign & track agreements' },
      ],
    },
    {
      title: 'Support',
      items: [
        { label: 'Tickets', href: '/vendor/tickets', icon: MessageSquare, description: 'Support & messages' },
        { label: 'Notifications', href: '/vendor/notifications', icon: Bell, description: 'Alerts & updates' },
      ],
    },
    {
      title: 'Account',
      items: [{ label: 'Account', href: '/vendor/account', icon: UserCog, description: 'Profile & settings' }],
    },
  ],
  axiom: [
    {
      title: 'Overview',
      items: [{ label: 'Dashboard', href: '/axiom/dashboard', icon: LayoutDashboard, description: 'Overview & activity' }],
    },
    {
      title: 'Operations',
      items: [
        { label: 'Vendor Maintenance', href: '/axiom/vendors', icon: Building2, description: 'Vendors & profiles' },
        { label: 'Invoice Review', href: '/axiom/invoice-review', icon: FileSearch, description: 'Approve submissions' },
        { label: 'Vendor Changes', href: '/axiom/vendor-change-requests', icon: UserCog, description: 'Pending requests' },
        { label: 'Bills', href: '/axiom/bills', icon: Receipt, description: 'Billing records' },
        { label: 'Ticket Inbox', href: '/axiom/tickets', icon: Inbox, description: 'Support queue' },
        { label: 'Sync Monitor', href: '/axiom/sync-monitor', icon: RefreshCcw, description: 'Integration health' },
        { label: 'Integrations', href: '/axiom/integrations', icon: Link2, description: 'Connected systems' },
      ],
    },
    {
      title: 'Compliance',
      items: [
        { label: 'Agreements', href: '/axiom/agreements', icon: FileSignature, description: 'E-signature & SSA tracking' },
      ],
    },
    {
      title: 'Sourcing',
      items: [
        { label: 'Job Requirements', href: '/axiom/sourcing/requirements', icon: Target, description: 'Openings from JobDiva' },
        { label: 'Recruitment Activity', href: '/axiom/sourcing/activities', icon: Activity, description: 'Candidate pipeline' },
        { label: 'Sourcing Queue', href: '/axiom/sourcing/queue', icon: Radar, description: 'Underfilled roles' },
        { label: 'Vendor Profiles', href: '/axiom/sourcing/vendor-profiles', icon: Building2, description: 'Specializations & match tags' },
        { label: 'Vendor Survey', href: '/axiom/sourcing/survey', icon: ClipboardList, description: 'Availability survey' },
        { label: 'Vendor Outreach', href: '/axiom/sourcing/outreach', icon: Send, description: 'Candidate requests' },
        { label: 'Submissions', href: '/axiom/sourcing/submissions', icon: UserPlus, description: 'Candidates received' },
      ],
    },
    {
      title: 'Reference',
      items: [
        { label: 'Vendor Scorecards', href: '/axiom/vendor-scorecards', icon: BarChart3, description: 'Performance metrics' },
        { label: 'Invoice History', href: '/axiom/invoice-history', icon: ClipboardList, description: 'Past invoices' },
        { label: 'QB Debug Room', href: '/axiom/quickbooks-debug', icon: Braces, description: 'QuickBooks tools' },
      ],
    },
  ],
};

export function Sidebar({
  userRole,
  isOpen = true,
  onClose,
  collapsed = false,
  onToggleCollapse,
}: SidebarProps) {
  const pathname = usePathname();
  const sections = navigation[userRole];
  const { unreadCount, invoiceReviewCount, complianceCount } = useNotifications();
  // Tickets count should reflect ticket-specific unread only — strip out
  // compliance and invoice-review counts that the bell badge aggregates.
  const ticketUnreadCount = Math.max(
    unreadCount - complianceCount - (userRole === 'axiom' ? invoiceReviewCount : 0),
    0
  );

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  // Per-item attention count, surfaced as a small chip on the right of the row.
  const badgeCount = (href: string): number => {
    if (href === '/vendor/tickets' || href === '/axiom/tickets') return ticketUnreadCount;
    if (href === '/axiom/invoice-review') return invoiceReviewCount;
    if (href === '/axiom/vendors' || href === '/vendor/compliance-documents') return complianceCount;
    return 0;
  };

  const helpHref = userRole === 'vendor' ? '/vendor/tickets' : '/axiom/tickets';
  const helpSubtitle =
    userRole === 'vendor'
      ? 'Open a support ticket and our team will help.'
      : 'Jump to the ticket inbox to respond.';

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          'portal-sidebar fixed top-0 z-40 flex h-screen shrink-0 flex-col overflow-x-hidden transition-all duration-300 md:sticky md:translate-x-0',
          collapsed ? 'w-16' : 'w-64',
          isOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        {/* Mobile close header */}
        <div className="flex items-center justify-between border-b border-sidebar-border p-4 md:hidden">
          <span className="font-semibold text-sidebar-foreground">Menu</span>
          <Button variant="ghost" size="icon" onClick={onClose} className="text-sidebar-foreground">
            <X className="h-5 w-5" />
          </Button>
        </div>

        {/* Brand identity + collapse toggle */}
        <div
          className={cn(
            'flex h-16 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-4',
            collapsed && 'flex-col justify-center gap-2 px-0'
          )}
        >
          <ProvelisLogo size={28} showWordmark={!collapsed} wordmark="Vendor Portal" />

          <button
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={cn(
              'hidden items-center justify-center p-1.5 text-sidebar-foreground/45 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground md:flex',
              collapsed ? 'mt-1' : 'ml-auto'
            )}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4 shrink-0" />
            ) : (
              <ChevronLeft className="h-4 w-4 shrink-0" />
            )}
          </button>
        </div>

        {/* Navigation */}
        <nav className={cn('flex-1 overflow-y-auto px-3 py-4', collapsed && 'px-2')}>
          {sections.map((section, sectionIndex) => (
            <div key={section.title} className={cn(sectionIndex > 0 && 'mt-6')}>
              {!collapsed ? (
                <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-sidebar-foreground/40">
                  {section.title}
                </p>
              ) : (
                sectionIndex > 0 && <div className="mx-2 mb-3 h-px bg-sidebar-border" />
              )}

              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const active = isActive(item.href);
                  const count = badgeCount(item.href);
                  const Icon = item.icon;

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={collapsed ? item.label : undefined}
                      onClick={onClose}
                      className={cn(
                        'group relative flex items-center gap-3 px-2.5 py-2 text-sm transition-colors',
                        collapsed && 'justify-center px-2',
                        active
                          ? 'bg-primary/10 text-primary'
                          : 'text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground'
                      )}
                    >
                      {active && (
                        <span
                          className="absolute inset-y-1.5 left-0 w-0.5 bg-primary"
                          aria-hidden="true"
                        />
                      )}

                      <Icon
                        strokeWidth={1.5}
                        className={cn(
                          'size-[18px] shrink-0',
                          active
                            ? 'text-primary'
                            : 'text-sidebar-foreground/55 group-hover:text-sidebar-foreground'
                        )}
                      />

                      {!collapsed && (
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate font-medium leading-tight">{item.label}</span>
                          <span
                            className={cn(
                              'truncate text-xs leading-tight',
                              active ? 'text-primary/70' : 'text-sidebar-foreground/45'
                            )}
                          >
                            {item.description}
                          </span>
                        </span>
                      )}

                      {!collapsed && count > 0 && (
                        <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">
                          {count > 99 ? '99+' : count}
                        </span>
                      )}

                      {collapsed && count > 0 && (
                        <span className="absolute right-1 top-1 size-1.5 bg-primary" aria-hidden="true" />
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Help card pinned to the bottom */}
        <div className="shrink-0 border-t border-sidebar-border p-3">
          {collapsed ? (
            <Link
              href={helpHref}
              title="Need a hand?"
              onClick={onClose}
              className="flex justify-center p-2 text-sidebar-foreground/55 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
            >
              <LifeBuoy className="size-5" />
            </Link>
          ) : (
            <Link
              href={helpHref}
              onClick={onClose}
              className="group flex items-start gap-3 border border-sidebar-border bg-sidebar-accent/40 p-3 transition-colors hover:bg-sidebar-accent"
            >
              <div className="flex size-8 shrink-0 items-center justify-center bg-primary/10 text-primary">
                <LifeBuoy className="size-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-sidebar-foreground">Need a hand?</p>
                <p className="mt-0.5 text-xs leading-snug text-sidebar-foreground/50">
                  {helpSubtitle}
                </p>
              </div>
            </Link>
          )}
        </div>
      </aside>
    </>
  );
}
