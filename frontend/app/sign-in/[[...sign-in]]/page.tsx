import { redirect } from 'next/navigation';
import { SignIn } from '@clerk/nextjs';

import { isClerkEnabled } from '@/lib/clerk-config';

/**
 * Clerk-hosted sign-in (pilot). Reached via the "Sign in with Clerk" action on
 * the login page. When Clerk is disabled this route does not exist as a usable
 * page — we send people to the normal login form instead.
 *
 * After a successful Clerk sign-in the user lands on /post-login, which
 * resolves their portal role from our DB and routes them to the right
 * dashboard (or back to login if their Clerk identity is not linked yet).
 */
export default function ClerkSignInPage() {
  if (!isClerkEnabled()) {
    redirect('/auth/login');
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 p-6">
      <SignIn
        path="/sign-in"
        signUpUrl="/auth/signup"
        forceRedirectUrl="/post-login"
        fallbackRedirectUrl="/post-login"
      />
    </div>
  );
}
