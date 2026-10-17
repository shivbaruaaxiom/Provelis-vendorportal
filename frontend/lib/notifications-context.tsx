'use client';

import { withBasePath } from '@/lib/base-path';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { vendorComplianceKeys } from '@/features/compliance/vendor/query-keys';
import { ticketKeys } from '@/features/tickets/shared/query-keys';
import { axiomVendorKeys } from '@/features/vendors/axiom/query-keys';

interface NotificationContextValue {
  unreadCount: number;
  invoiceReviewCount: number;
  complianceCount: number;
  decrementCount: (amount?: number) => void;
  refreshInvoiceReviewCount: () => Promise<void>;
  refreshComplianceCount: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue>({
  unreadCount: 0,
  invoiceReviewCount: 0,
  complianceCount: 0,
  decrementCount: () => {},
  refreshInvoiceReviewCount: async () => {},
  refreshComplianceCount: async () => {},
});

export function useNotifications() {
  return useContext(NotificationContext);
}

interface NotificationProviderProps {
  children: React.ReactNode;
  userRole: string;
}

export function NotificationProvider({ children, userRole }: NotificationProviderProps) {
  const queryClient = useQueryClient();
  const [unreadCount, setUnreadCount] = useState(0);
  const [invoiceReviewCount, setInvoiceReviewCount] = useState(0);
  const [complianceCount, setComplianceCount] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectDelay = useRef(2000);

  const refreshInvoiceReviewCount = useCallback(async () => {
    if (userRole !== 'axiom') {
      setInvoiceReviewCount(0);
      return;
    }

    try {
      const res = await fetch(withBasePath('/api/axiom/notifications/invoice-review/unread-count'));
      if (!res.ok) return;
      const data = (await res.json()) as { unread_count?: number };
      if (typeof data.unread_count === 'number') {
        setInvoiceReviewCount(data.unread_count);
      }
    } catch {
      // ignore transient refresh failures
    }
  }, [userRole]);

  const refreshComplianceCount = useCallback(async () => {
    const url =
      userRole === 'axiom'
        ? '/api/axiom/notifications/compliance/unread-count'
        : userRole === 'vendor'
          ? '/api/vendor/notifications/compliance/unread-count'
          : null;
    if (!url) {
      setComplianceCount(0);
      return;
    }

    try {
      const res = await fetch(withBasePath(url));
      if (!res.ok) return;
      const data = (await res.json()) as { unread_count?: number };
      if (typeof data.unread_count === 'number') {
        setComplianceCount(data.unread_count);
      }
    } catch {
      // ignore transient refresh failures
    }
  }, [userRole]);

  // Fetch the initial unread count from the backend on mount.
  useEffect(() => {
    const url =
      userRole === 'vendor'
        ? '/api/vendor/notifications/unread-count'
        : userRole === 'axiom'
          ? '/api/axiom/notifications/unread-count'
          : null;
    if (!url) return;

    fetch(withBasePath(url))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { unread_count: number } | null) => {
        if (data && typeof data.unread_count === 'number') {
          setUnreadCount(data.unread_count);
        }
      })
      .catch(() => {});
  }, [userRole]);

  useEffect(() => {
    void refreshInvoiceReviewCount();
    void refreshComplianceCount();
  }, [refreshInvoiceReviewCount, refreshComplianceCount]);

  useEffect(() => {
    if (userRole !== 'axiom' && userRole !== 'vendor') return;

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        if (userRole === 'axiom') void refreshInvoiceReviewCount();
        void refreshComplianceCount();
      }
    };

    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        if (userRole === 'axiom') void refreshInvoiceReviewCount();
        void refreshComplianceCount();
      }
    }, 30_000);

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [refreshInvoiceReviewCount, refreshComplianceCount, userRole]);

  const invalidateTicketQueries = useCallback(
    (payload: NotificationEventPayload) => {
      if (userRole !== 'vendor' && userRole !== 'axiom') {
        return;
      }

      const ticketId = getTicketIdFromNotificationPayload(payload);
      void queryClient.invalidateQueries({ queryKey: ticketKeys.list(userRole) });

      if (ticketId) {
        void queryClient.invalidateQueries({
          queryKey: ticketKeys.detail(userRole, ticketId),
        });
        return;
      }

      void queryClient.invalidateQueries({ queryKey: ticketKeys.role(userRole) });
    },
    [queryClient, userRole]
  );

  const invalidateComplianceQueries = useCallback(
    (payload: NotificationEventPayload) => {
      const vendorId = getVendorIdFromNotificationPayload(payload);

      if (userRole === 'vendor') {
        void queryClient.invalidateQueries({ queryKey: vendorComplianceKeys.documents() });
        void queryClient.invalidateQueries({ queryKey: vendorComplianceKeys.eligibility() });
        return;
      }

      if (userRole === 'axiom' && vendorId) {
        void queryClient.invalidateQueries({
          queryKey: axiomVendorKeys.complianceDocuments(vendorId),
        });
        void queryClient.invalidateQueries({
          queryKey: axiomVendorKeys.complianceEligibility(vendorId),
        });
      }
    },
    [queryClient, userRole]
  );

  // WebSocket connection with automatic reconnection.
  const connect = useCallback(async () => {
    if (userRole !== 'vendor' && userRole !== 'axiom') return;

    // Fetch a short-lived (~30s) WS ticket. The long-lived access token stays
    // server-side in the httpOnly cookie; only the ticket touches JS.
    let ticket: string | null = null;
    try {
      const res = await fetch(withBasePath('/api/ws-token'));
      if (!res.ok) return;
      const body = (await res.json()) as { ticket: string | null };
      ticket = body.ticket;
    } catch {
      return;
    }
    if (!ticket) return;

    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL?.trim();
    if (!backendUrl) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error('NEXT_PUBLIC_BACKEND_URL must be set in production.');
      }
      return;
    }
    const wsBase = backendUrl.replace(/^https/, 'wss').replace(/^http/, 'ws');
    const wsPath =
      userRole === 'vendor'
        ? '/api/v1/ws/vendor/notifications'
        : '/api/v1/ws/internal/notifications';
    const ws = new WebSocket(`${wsBase}${wsPath}?ticket=${encodeURIComponent(ticket)}`);
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectDelay.current = 2000; // reset back-off on successful connect
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data as string) as NotificationEventPayload;
        if (data.type === 'NEW_TICKET_MESSAGE' || data.type === 'NEW_VENDOR_MESSAGE') {
          setUnreadCount((prev) => prev + 1);
          invalidateTicketQueries(data);
        }
        if (data.type === 'INVOICE_PENDING_REVIEW') {
          setUnreadCount((prev) => prev + 1);
        }
        if (data.type === 'INVOICE_APPROVED') {
          setUnreadCount((prev) => prev + 1);
        }
        if (isComplianceNotification(data.type)) {
          setUnreadCount((prev) => prev + 1);
          setComplianceCount((prev) => prev + 1);
          invalidateComplianceQueries(data);
        }
        if (
          userRole === 'axiom' &&
          (data.type === 'NEW_TICKET_MESSAGE' ||
            data.type === 'NEW_VENDOR_MESSAGE' ||
            data.type === 'INVOICE_PENDING_REVIEW')
        ) {
          void refreshInvoiceReviewCount();
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      wsRef.current = null;
      // Exponential back-off capped at 30 s.
      const delay = reconnectDelay.current;
      reconnectDelay.current = Math.min(delay * 2, 30_000);
      reconnectTimer.current = setTimeout(() => {
        void connect();
      }, delay);
    };
  }, [invalidateComplianceQueries, invalidateTicketQueries, refreshInvoiceReviewCount, userRole]);

  useEffect(() => {
    void connect();

    // Keepalive ping every 25 s to prevent idle disconnects.
    const ping = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send('ping');
      }
    }, 25_000);

    return () => {
      clearInterval(ping);
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
    };
  }, [connect]);

  const decrementCount = useCallback(
    (amount = 1) => setUnreadCount((current) => Math.max(current - amount, 0)),
    []
  );

  return (
    <NotificationContext.Provider
      value={{
        unreadCount,
        invoiceReviewCount,
        complianceCount,
        decrementCount,
        refreshInvoiceReviewCount,
        refreshComplianceCount,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

interface NotificationEventPayload {
  type: string;
  ticket_id?: string | null;
  ticketId?: string | null;
  vendor_id?: string | null;
  vendorId?: string | null;
  entity_id?: string | null;
  entityId?: string | null;
  entity_type?: string | null;
  entityType?: string | null;
  metadata?: {
    ticket_id?: string | null;
    ticketId?: string | null;
    vendor_id?: string | null;
    vendorId?: string | null;
    entity_id?: string | null;
    entityId?: string | null;
  } | null;
}

function isComplianceNotification(type: string) {
  return (
    type === 'COMPLIANCE_DOCUMENT_PENDING_REVIEW' ||
    type === 'COMPLIANCE_DOCUMENT_REPLACEMENT_PENDING_REVIEW' ||
    type === 'COMPLIANCE_DOCUMENT_APPROVED' ||
    type === 'COMPLIANCE_DOCUMENT_REJECTED'
  );
}

function getVendorIdFromNotificationPayload(payload: NotificationEventPayload) {
  if (typeof payload.vendor_id === 'string' && payload.vendor_id.trim() !== '') {
    return payload.vendor_id;
  }

  if (typeof payload.vendorId === 'string' && payload.vendorId.trim() !== '') {
    return payload.vendorId;
  }

  if (payload.metadata) {
    if (
      typeof payload.metadata.vendor_id === 'string' &&
      payload.metadata.vendor_id.trim() !== ''
    ) {
      return payload.metadata.vendor_id;
    }

    if (
      typeof payload.metadata.vendorId === 'string' &&
      payload.metadata.vendorId.trim() !== ''
    ) {
      return payload.metadata.vendorId;
    }
  }

  return null;
}

function getTicketIdFromNotificationPayload(payload: NotificationEventPayload) {
  if (typeof payload.ticket_id === 'string' && payload.ticket_id.trim() !== '') {
    return payload.ticket_id;
  }

  if (typeof payload.ticketId === 'string' && payload.ticketId.trim() !== '') {
    return payload.ticketId;
  }

  const entityType = (payload.entity_type ?? payload.entityType ?? '').toLowerCase();
  if (entityType === 'ticket') {
    if (typeof payload.entity_id === 'string' && payload.entity_id.trim() !== '') {
      return payload.entity_id;
    }
    if (typeof payload.entityId === 'string' && payload.entityId.trim() !== '') {
      return payload.entityId;
    }
  }

  if (payload.metadata) {
    if (
      typeof payload.metadata.ticket_id === 'string' &&
      payload.metadata.ticket_id.trim() !== ''
    ) {
      return payload.metadata.ticket_id;
    }

    if (
      typeof payload.metadata.ticketId === 'string' &&
      payload.metadata.ticketId.trim() !== ''
    ) {
      return payload.metadata.ticketId;
    }

    if (
      typeof payload.metadata.entity_id === 'string' &&
      payload.metadata.entity_id.trim() !== ''
    ) {
      return payload.metadata.entity_id;
    }

    if (
      typeof payload.metadata.entityId === 'string' &&
      payload.metadata.entityId.trim() !== ''
    ) {
      return payload.metadata.entityId;
    }
  }

  return null;
}
