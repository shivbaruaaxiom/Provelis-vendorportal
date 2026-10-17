import 'server-only';

import { cookies } from 'next/headers';
import { auth } from '@clerk/nextjs/server';
import { AUTH_TOKEN_COOKIE_NAME } from '@/lib/session';
import { isClerkEnabled } from '@/lib/clerk-config';

const DEFAULT_BACKEND_REQUEST_TIMEOUT_MS = 15000;

/**
 * Thrown when a backend request exceeds the configured timeout.
 * Route handlers can catch this to return a graceful fallback instead of
 * propagating an unhandled AbortError that crashes the response pipeline.
 */
export class BackendTimeoutError extends Error {
  constructor() {
    super('Backend request timed out.');
    this.name = 'BackendTimeoutError';
  }
}

export function getBackendBaseUrl() {
  const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL?.trim();
  if (backendUrl) {
    return backendUrl;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('NEXT_PUBLIC_BACKEND_URL must be set in production.');
  }

  return 'http://127.0.0.1:8000';
}

/**
 * Mint a fresh backend bearer from the current Clerk session, if any.
 * Returns null when Clerk is disabled, there is no Clerk session, or token
 * minting fails — so callers cleanly fall back to "unauthenticated".
 */
async function getClerkBackendToken(): Promise<string | null> {
  if (!isClerkEnabled()) {
    return null;
  }
  try {
    const { getToken } = await auth();
    return (await getToken()) ?? null;
  } catch {
    return null;
  }
}

/**
 * The single source of the backend bearer token for all server-side calls.
 *
 * Legacy custom-auth sessions take precedence: if the vp_auth_token cookie is
 * present we use it unchanged. Only when there is no legacy cookie do we fall
 * back to a Clerk-issued token. With Clerk disabled this is byte-for-byte the
 * previous behavior (legacy cookie, else null), so every one of the ~70 route
 * handlers that calls this becomes Clerk-aware without any per-file change.
 */
export async function getAuthTokenFromCookies() {
  const cookieStore = await cookies();
  const legacyToken = cookieStore.get(AUTH_TOKEN_COOKIE_NAME)?.value;
  if (legacyToken) {
    return legacyToken;
  }
  return getClerkBackendToken();
}

export async function fetchBackendFromServer(
  path: string,
  init?: RequestInit,
  token?: string | null,
  timeoutOverrideMs?: number
) {
  const timeoutMs = timeoutOverrideMs ?? getBackendRequestTimeoutMs();
  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const { signal, dispose } = createTimeoutSignal(timeoutMs, init?.signal);
  try {
    return await fetch(`${getBackendBaseUrl()}${path}`, {
      ...init,
      headers,
      cache: 'no-store',
      signal,
    });
  } catch (err) {
    // Normalise AbortError (fetch timeout) into a typed error so callers don't
    // have to inspect error.name themselves and so Next.js doesn't swallow it
    // with "Cannot set property message ... which has only a getter".
    if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
      throw new BackendTimeoutError();
    }
    throw err;
  } finally {
    dispose();
  }
}

export async function readBackendError(response: Response, fallbackMessage: string) {
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (contentType.includes('application/json')) {
    const payload = (await response.json().catch(() => null)) as { detail?: string } | null;
    return payload?.detail || fallbackMessage;
  }

  const text = (await response.text().catch(() => '')).trim();
  if (!text) {
    return fallbackMessage;
  }

  const firstLine = text.split('\n')[0]?.trim();
  return firstLine || fallbackMessage;
}

function getBackendRequestTimeoutMs() {
  const rawValue = process.env.BACKEND_REQUEST_TIMEOUT_MS?.trim();
  if (!rawValue) {
    return DEFAULT_BACKEND_REQUEST_TIMEOUT_MS;
  }

  const parsed = Number.parseInt(rawValue, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_BACKEND_REQUEST_TIMEOUT_MS;
  }

  return parsed;
}

function createTimeoutSignal(timeoutMs: number, signal?: AbortSignal | null) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener('abort', forwardAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timeoutId);
      if (signal) {
        signal.removeEventListener('abort', forwardAbort);
      }
    },
  };
}
