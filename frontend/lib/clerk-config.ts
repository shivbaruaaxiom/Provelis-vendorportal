/**
 * Single source of truth for whether the Clerk auth path is active on the
 * frontend.
 *
 * Mirrors the backend's CLERK_ENABLED gate: Clerk is considered "enabled" only
 * when a publishable key is configured. With no key (the default today), every
 * Clerk touch point — the provider, the middleware, login routing — becomes an
 * inert passthrough and the app behaves exactly as it did before Clerk was
 * added. This keeps the integration safe to merge before the live keys land.
 *
 * NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY is inlined at build time, so this helper is
 * safe to call from both server and client components.
 */
export const clerkPublishableKey =
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() ?? '';

export function isClerkEnabled(): boolean {
  return clerkPublishableKey.length > 0;
}
