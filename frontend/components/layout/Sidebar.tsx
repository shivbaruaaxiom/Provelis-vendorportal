'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bell,
  Braces,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileSearch,
  Inbox,
  LayoutDashboard,
  Link2,
  MessageSquare,
  RefreshCcw,
  Receipt,
  ReceiptText,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { getRoleLabel, type PortalRole } from '@/lib/session';
import { useNotifications } from '@/lib/notifications-context';

interface SidebarProps {
  userRole: PortalRole;
  isOpen?: boolean;
  onClose?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

const navigation = {
  vendor: [
    {
      title: 'Overview',
      items: [
        { label: 'Dashboard', href: '/vendor/dashboard', icon: LayoutDashboard },
        { label: 'Candidates', href: '/vendor/workers', icon: Users },
      ],
    },
    {
      title: 'Billing',
      items: [
        { label: 'Create Invoice', href: '/vendor/create-invoice', icon: ReceiptText },
        { label: 'Invoice Status', href: '/vendor/invoice-status', icon: ClipboardList },
      ],
    },
    {
      title: 'Compliance',
      items: [
        { label: 'Compliance Documents', href: '/vendor/compliance-documents', icon: ShieldCheck },
      ],
    },
    {
      title: 'Support',
      items: [
        { label: 'Tickets', href: '/vendor/tickets', icon: MessageSquare },
        { label: 'Notifications', href: '/vendor/notifications', icon: Bell },
      ],
    },
  ],
  axiom: [
    {
      title: 'Overview',
      items: [{ label: 'Dashboard', href: '/axiom/dashboard', icon: LayoutDashboard }],
    },
    {
      title: 'Operations',
      items: [
        { label: 'Vendor Maintenance', href: '/axiom/vendors', icon: Building2 },
        { label: 'Invoice Review', href: '/axiom/invoice-review', icon: FileSearch },
        { label: 'Bills', href: '/axiom/bills', icon: Receipt },
        { label: 'Ticket Inbox', href: '/axiom/tickets', icon: Inbox },
        { label: 'Sync Monitor', href: '/axiom/sync-monitor', icon: RefreshCcw },
        { label: 'Integrations', href: '/axiom/integrations', icon: Link2 },
      ],
    },
    {
      title: 'Reference',
      items: [
        { label: 'Invoice History', href: '/axiom/invoice-history', icon: ClipboardList },
        { label: 'QB Debug Room', href: '/axiom/quickbooks-debug', icon: Braces },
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
  // Tickets dot should reflect ticket-specific unread only — strip out
  // compliance and invoice-review counts that the bell badge aggregates.
  const ticketUnreadCount = Math.max(
    unreadCount - complianceCount - (userRole === 'axiom' ? invoiceReviewCount : 0),
    0
  );

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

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
          'portal-sidebar fixed top-0 z-40 h-screen overflow-y-auto overflow-x-hidden transition-all duration-300 md:sticky md:translate-x-0',
          collapsed ? 'w-16' : 'w-64',
          isOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        {/* Mobile close header */}
        <div className="flex items-center justify-between border-b border-sidebar-border p-4 md:hidden">
          <span className="font-semibold text-sidebar-foreground">Menu</span>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="text-sidebar-foreground"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>

        {/* Workspace badge + collapse toggle */}
        <div className={cn('p-4 transition-all duration-300', collapsed && 'flex flex-col items-center')}>
          <div
            className={cn(
              "w-[224px] relative flex items-center gap-3 rounded-xl border border-sidebar-primary/10 bg-gradient-to-tr from-sidebar-primary/5 to-transparent p-2 shadow-sm transition-opacity duration-300",
              collapsed ? "opacity-0 pointer-events-none" : "opacity-100"
            )}
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sidebar-primary to-sidebar-primary/80 text-sidebar-primary-foreground shadow-md">
              <Building2 className="h-5 w-5" />
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-bold uppercase tracking-wider text-sidebar-primary/80">
                Workspace
              </span>
              <span className="text-sm font-semibold tracking-tight text-sidebar-foreground">
                {getRoleLabel(userRole).replace(' Workspace', '')}
              </span>
            </div>
          </div>

          {/* Collapse / expand toggle – desktop only */}
          <button
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={cn(
              'mt-3 hidden items-center justify-center rounded-lg p-1.5 text-sidebar-foreground/50 transition-all duration-200 hover:bg-sidebar-accent hover:text-sidebar-foreground md:flex',
              collapsed ? 'w-full' : 'ml-auto'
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
        <nav className={cn('space-y-8 p-2 pb-20', !collapsed && 'p-4 pb-20')}>
          {sections.map((section) => (
            <div key={section.title}>
              {/* Section label – hidden when collapsed */}
              {!collapsed && (
                <div className="mb-3">
                  <p className="px-3 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/50">
                    {section.title}
                  </p>
                </div>
              )}
              {/* Divider when collapsed */}
              {collapsed && <div className="mx-2 mb-3 h-px bg-sidebar-border" />}

              <div className="space-y-1">
                {section.items.map((item) => {
                  const showTicketDot =
                    ticketUnreadCount > 0 &&
                    ((userRole === 'vendor' && item.href === '/vendor/tickets') ||
                      (userRole === 'axiom' && item.href === '/axiom/tickets'));
                  const showInvoiceReviewDot =
                    userRole === 'axiom' &&
                    item.href === '/axiom/invoice-review' &&
                    invoiceReviewCount > 0;
                  const showComplianceDot =
                    complianceCount > 0 &&
                    ((userRole === 'axiom' && item.href === '/axiom/vendors') ||
                      (userRole === 'vendor' && item.href === '/vendor/compliance-documents'));
                  const showDot = showTicketDot || showInvoiceReviewDot || showComplianceDot;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={collapsed ? item.label : undefined}
                      className={cn(
                        'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-200',
                        collapsed && 'justify-center px-2',
                        isActive(item.href)
                          ? 'bg-sidebar-primary/10 text-sidebar-primary'
                          : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground'
                      )}
                      onClick={onClose}
                    >
                      <item.icon className="h-4 w-4 shrink-0" />
                      {!collapsed && <span>{item.label}</span>}
                      {!collapsed && showDot && (
                        <span className="ml-auto h-2 w-2 rounded-full bg-destructive" />
                      )}
                      {!collapsed && !showDot && isActive(item.href) && (
                        <ChevronRight className="ml-auto h-4 w-4" />
                      )}
                      {collapsed && showDot && (
                        <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-destructive" />
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>


      </aside>
    </>
  );
}
