'use client';

import { withBasePath } from '@/lib/base-path';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { useNotifications } from '@/lib/notifications-context';
import { type PortalRole } from '@/lib/session';

interface NotificationItem {
  notification_id: string;
  title: string;
  detail: string;
  is_read: boolean;
  created_at: string;
  entity_type: string | null;
  entity_id: string | null;
  route_path?: string | null;
}

function resolveHref(
  userRole: PortalRole,
  entity_type: string | null,
  entity_id: string | null,
  route_path?: string | null
): string | null {
  if (route_path) return route_path;
  if (!entity_id) return null;
  if (entity_type === 'ticket') {
    return userRole === 'vendor' ? `/vendor/tickets/${entity_id}` : `/axiom/tickets/${entity_id}`;
  }
  if (entity_type === 'invoice') {
    return userRole === 'vendor' ? `/vendor/invoice-status` : `/axiom/invoice-review/${entity_id}`;
  }
  if (entity_type === 'compliance_document' && userRole === 'vendor') {
    return '/vendor/compliance-documents';
  }
  return null;
}

function formatRelativeTime(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

interface NotificationDropdownProps {
  userRole: PortalRole;
}

export function NotificationDropdown({ userRole }: NotificationDropdownProps) {
  const { unreadCount, decrementCount, refreshInvoiceReviewCount, refreshComplianceCount } =
    useNotifications();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const fetchedRef = useRef(false);
  const router = useRouter();

  const fetchNotifications = useCallback(async () => {
    const url =
      userRole === 'vendor'
        ? '/api/vendor/notifications'
        : userRole === 'axiom'
          ? '/api/axiom/notifications'
          : null;
    if (!url) return;
    setLoading(true);
    try {
      const res = await fetch(withBasePath(url));
      if (res.ok) {
        const data = (await res.json()) as { notifications: NotificationItem[] };
        setNotifications((data.notifications ?? []).filter((notification) => !notification.is_read));
      }
    } catch {
      // silently fail — badge count still works
    } finally {
      setLoading(false);
    }
  }, [userRole]);

  useEffect(() => {
    if (open) {
      // Refetch on each open so the list stays fresh.
      fetchedRef.current = false;
    }
    if (open && !fetchedRef.current) {
      fetchedRef.current = true;
      void fetchNotifications();
    }
  }, [open, fetchNotifications]);

  const markNotificationRead = useCallback(
    async (notificationId: string) => {
      const url =
        userRole === 'vendor'
          ? '/api/vendor/notifications'
          : userRole === 'axiom'
            ? '/api/axiom/notifications'
            : null;
      if (!url) {
        return;
      }

      try {
        const res = await fetch(withBasePath(url), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ notification_ids: [notificationId] }),
        });
        if (!res.ok) {
          return;
        }
        setNotifications((current) =>
          current.filter((notification) => notification.notification_id !== notificationId)
        );
        decrementCount();
        if (userRole === 'axiom') {
          await refreshInvoiceReviewCount();
        }
        await refreshComplianceCount();
      } catch {
        // Best-effort update; navigation still proceeds.
      }
    },
    [decrementCount, refreshComplianceCount, refreshInvoiceReviewCount, userRole]
  );

  const markAllNotificationsRead = useCallback(async () => {
    const url =
      userRole === 'vendor'
        ? '/api/vendor/notifications'
        : userRole === 'axiom'
          ? '/api/axiom/notifications'
          : null;
    if (!url || notifications.length === 0) {
      return;
    }

    setMarkingAllRead(true);
    try {
      const res = await fetch(withBasePath(url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        return;
      }

      const clearedCount = notifications.length;
      setNotifications([]);
      decrementCount(clearedCount);
      if (userRole === 'axiom') {
        await refreshInvoiceReviewCount();
      }
      await refreshComplianceCount();
    } catch {
      // Best-effort update; keep current list if the request fails.
    } finally {
      setMarkingAllRead(false);
    }
  }, [
    decrementCount,
    notifications.length,
    refreshComplianceCount,
    refreshInvoiceReviewCount,
    userRole,
  ]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Notifications" className="relative">
          <Bell className="h-5 w-5 text-muted-foreground hover:text-foreground" />
          {unreadCount > 0 && (
            <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-destructive-foreground">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-80 overflow-hidden p-0" sideOffset={8}>
        <div className="flex items-center justify-between px-4 py-3">
          <p className="text-sm font-semibold text-foreground">Notifications</p>
          <div className="flex items-center gap-3">
            {notifications.length > 0 && (
              <span className="text-xs text-muted-foreground">
                {notifications.length} unread
              </span>
            )}
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={() => void markAllNotificationsRead()}
                disabled={markingAllRead}
                className="text-xs font-medium text-primary transition-colors hover:text-primary/80 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {markingAllRead ? 'Marking…' : 'Mark all as read'}
              </button>
            )}
          </div>
        </div>

        <Separator />

        {userRole !== 'vendor' && userRole !== 'axiom' ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">
            No notifications.
          </div>
        ) : loading ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">
            Loading…
          </div>
        ) : notifications.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">
            You're all caught up.
          </div>
        ) : (
          <div className="max-h-[min(20rem,calc(100vh-8rem))] overflow-y-auto">
            <ul className="divide-y">
              {notifications.map((n) => {
                const href = resolveHref(userRole, n.entity_type, n.entity_id, n.route_path);
                const inner = (
                  <>
                    <p className={`text-sm font-medium ${n.is_read ? 'text-muted-foreground' : 'text-foreground'}`}>
                      {!n.is_read && (
                        <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-primary align-middle" />
                      )}
                      {n.title}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">{n.detail}</p>
                    <p className="mt-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                      {formatRelativeTime(n.created_at)}
                    </p>
                  </>
                );
                return href ? (
                  <li key={n.notification_id}>
                    <Link
                      href={href}
                      onClick={async (event) => {
                        event.preventDefault();
                        await markNotificationRead(n.notification_id);
                        setOpen(false);
                        router.push(href);
                      }}
                      className="block px-4 py-3 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {inner}
                    </Link>
                  </li>
                ) : (
                  <li key={n.notification_id} className="px-4 py-3">
                    {inner}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
