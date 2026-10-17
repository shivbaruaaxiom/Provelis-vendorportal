/**
 * Next.js applies the configured `basePath` (`/vendor`) automatically to
 * `<Link>`, `next/navigation` router calls, and `next/image` — but NOT to raw
 * `fetch()`, `WebSocket`, or `window.location` URLs. A root-absolute path like
 * `/api/auth/login` therefore resolves against the site root (the marketing
 * site at `provelis.ai/`), not `/vendor/...`, and 404s.
 *
 * Wrap every app-internal, root-absolute client URL with `withBasePath()` so it
 * targets this portal's own routes. Already-prefixed and external (non-`/`)
 * paths are returned unchanged, so this is safe to apply idempotently.
 *
 * NEXT_PUBLIC_BASE_PATH is re-exported from next.config.mjs's resolved basePath,
 * so this stays in lock-step with the framework's own basePath.
 */
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/+$/, '');

export function withBasePath(path: string): string {
  if (!path.startsWith('/')) {
    return path;
  }
  if (BASE_PATH && (path === BASE_PATH || path.startsWith(`${BASE_PATH}/`))) {
    return path;
  }
  return `${BASE_PATH}${path}`;
}
