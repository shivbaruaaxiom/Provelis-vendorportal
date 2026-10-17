import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { formatWorkspaceDateTime, loadVendorNotifications } from '@/lib/vendor-workspace';

function formatNotificationType(type: string) {
  return type
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export default async function VendorNotificationsPage() {
  const { notifications, error } = await loadVendorNotifications();
  const unreadCount = notifications.filter((notification) => !notification.is_read).length;

  return (
    <div className="space-y-3">
      {error && (
        <p className="border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
          <div className="flex items-baseline gap-2">
            <p className="ax-label text-foreground">Notifications</p>
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {notifications.length}
            </span>
          </div>
          {unreadCount > 0 && (
            <span className="inline-flex items-center gap-1.5 border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
              <span className="size-1.5 bg-primary" />
              {unreadCount} unread
            </span>
          )}
        </div>

        {!error && notifications.length === 0 ? (
          <p className="px-3 py-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">No notifications yet.</span> Alerts and
            updates from Axiom will appear here.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {notifications.map((notification) => {
              const body = (
                <>
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      {!notification.is_read && (
                        <span
                          aria-label="Unread"
                          className="size-1.5 shrink-0 bg-primary"
                        />
                      )}
                      <p
                        className={
                          notification.is_read
                            ? 'truncate text-[13px] text-foreground'
                            : 'truncate text-[13px] font-semibold text-foreground'
                        }
                      >
                        {notification.title}
                      </p>
                      <span className="hidden shrink-0 text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground sm:inline">
                        {formatNotificationType(notification.notification_type)}
                      </span>
                    </div>
                    <span className="shrink-0 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground">
                      {formatWorkspaceDateTime(notification.created_at)}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                    {notification.detail}
                  </p>
                </>
              );

              return (
                <li key={notification.notification_id}>
                  {notification.route_path ? (
                    <Link
                      href={notification.route_path}
                      className="block px-3 py-2 transition-colors hover:bg-muted/40"
                    >
                      {body}
                    </Link>
                  ) : (
                    <div className="px-3 py-2">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
