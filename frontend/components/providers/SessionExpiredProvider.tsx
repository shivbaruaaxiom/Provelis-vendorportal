'use client';

import { withBasePath } from '@/lib/base-path';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { SESSION_EXPIRED_REASON } from '@/lib/session';

interface SessionExpiredContextValue {
  openSessionExpiredDialog: () => void;
}

const SessionExpiredContext = createContext<SessionExpiredContextValue>({
  openSessionExpiredDialog: () => {},
});

const EXCLUDED_AUTH_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/forgot-password',
  '/api/auth/reset-password/verify',
  '/api/auth/reset-password/complete',
  '/api/auth/vendor-setup',
]);

export function SessionExpiredProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const originalFetchRef = useRef<typeof window.fetch | null>(null);

  const openSessionExpiredDialog = useCallback(() => {
    setIsOpen(true);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || originalFetchRef.current) {
      return;
    }

    const originalFetch = window.fetch.bind(window);
    originalFetchRef.current = originalFetch;

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await originalFetch(input, init);
      void inspectForExpiredSession(input, response, openSessionExpiredDialog);
      return response;
    };

    return () => {
      if (originalFetchRef.current) {
        window.fetch = originalFetchRef.current;
        originalFetchRef.current = null;
      }
    };
  }, []);

  const contextValue = useMemo(
    () => ({ openSessionExpiredDialog }),
    [openSessionExpiredDialog]
  );

  const handleSignInAgain = async () => {
    if (isRedirecting) {
      return;
    }

    setIsRedirecting(true);

    try {
      const fetchImpl = originalFetchRef.current ?? window.fetch.bind(window);
      await fetchImpl('/api/auth/logout', { method: 'POST' });
    } catch {
      // Continue with the redirect even if logout cleanup fails.
    } finally {
      window.location.assign(withBasePath(`/auth/login?reason=${SESSION_EXPIRED_REASON}`));
    }
  };

  return (
    <SessionExpiredContext.Provider value={contextValue}>
      {children}
      <Dialog open={isOpen} onOpenChange={() => {}}>
        <DialogContent
          showCloseButton={false}
          onEscapeKeyDown={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>Session expired</DialogTitle>
            <DialogDescription>
              Your sign-in session has expired. Sign in again to keep working in the portal.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={handleSignInAgain} disabled={isRedirecting} className="w-full sm:w-auto">
              {isRedirecting ? 'Redirecting...' : 'Sign in again'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SessionExpiredContext.Provider>
  );
}

export function useSessionExpiredDialog() {
  return useContext(SessionExpiredContext);
}

async function inspectForExpiredSession(
  input: RequestInfo | URL,
  response: Response,
  onExpired: () => void
) {
  if (!shouldInspectRequest(input) || response.status !== 401) {
    return;
  }

  onExpired();
}

function shouldInspectRequest(input: RequestInfo | URL) {
  const requestUrl = resolveRequestPath(input);
  if (!requestUrl) {
    return false;
  }

  if (!requestUrl.startsWith('/api/')) {
    return false;
  }

  return !EXCLUDED_AUTH_PATHS.has(requestUrl);
}

function resolveRequestPath(input: RequestInfo | URL) {
  if (typeof window === 'undefined') {
    return null;
  }

  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.origin !== window.location.origin) {
      return null;
    }
    return parsed.pathname;
  } catch {
    return null;
  }
}
