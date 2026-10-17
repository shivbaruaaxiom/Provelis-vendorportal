import { clerkMiddleware } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

import { isClerkEnabled } from '@/lib/clerk-config';

/**
 * Clerk middleware is enabled only when a publishable key is configured.
 *
 * Two important safety properties:
 *  1. When Clerk is NOT configured, this is a plain passthrough — the app
 *     behaves exactly as it did before middleware existed.
 *  2. Even when enabled, `clerkMiddleware()` only attaches Clerk's auth
 *     context to the request; it does NOT protect or redirect any route on its
 *     own. Route protection stays where it is today: the layout-based
 *     `requireSession` guards. So turning Clerk on is non-disruptive.
 */
const handler = isClerkEnabled()
  ? clerkMiddleware()
  : function passthrough(_req: NextRequest) {
      return NextResponse.next();
    };

export default handler;

export const config = {
  matcher: [
    // Run on app routes, skipping Next internals and static assets.
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpg|jpeg|png|gif|svg|ico|webp|avif|woff2?|ttf|otf|map)).*)',
    // Always run on API routes.
    '/(api|trpc)(.*)',
  ],
};
