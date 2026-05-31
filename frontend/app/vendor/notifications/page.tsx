import { Card } from '@/components/ui/card';
import { formatWorkspaceDateTime, loadVendorNotifications } from '@/lib/vendor-workspace';

export default async function VendorNotificationsPage() {
  const { notifications, error } = await loadVendorNotifications();

  return (
    <div className="space-y-6">
      <section>
        <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">Vendor Alerts</p>
        <h1 className="mt-2 text-3xl font-semibold text-foreground">Notifications</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Central feed for invoice status changes, compliance document reviews, ticket replies,
          and payment updates that affect your monthly billing workflow.
        </p>
      </section>

      {error && <Card className="p-6 text-sm text-destructive">{error}</Card>}
      {!error && notifications.length === 0 && (
        <Card className="p-6 text-sm text-muted-foreground">No notifications yet.</Card>
      )}
      <div className="space-y-4">
        {notifications.map((notification) => (
          <Card key={notification.notification_id} className="p-6">
            <p className="font-medium text-foreground">{notification.title}</p>
            <p className="mt-2 text-sm text-muted-foreground">{notification.detail}</p>
            <p className="mt-3 text-xs uppercase tracking-wider text-muted-foreground">
              {formatWorkspaceDateTime(notification.created_at)}
            </p>
          </Card>
        ))}
      </div>
    </div>
  );
}
