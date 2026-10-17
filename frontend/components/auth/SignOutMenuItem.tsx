'use client';

import { withBasePath } from '@/lib/base-path';
import { useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { useClerk } from '@clerk/nextjs';

import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { isClerkEnabled } from '@/lib/clerk-config';

/**
 * Sign-out menu item that works for both auth systems during the transition.
 *
 * The Clerk variant is rendered ONLY when Clerk is enabled, so useClerk() is
 * never called without a <ClerkProvider> ancestor. isClerkEnabled() is a
 * build-time constant, so the branch is stable across renders (no hook-order
 * issues).
 */
async function clearLegacySession(): Promise<void> {
  try {
    // Revokes the legacy auth_sessions row (no-op for a Clerk token) and clears
    // the vp_auth_token cookie. Tolerant by design — logout must never block.
    await fetch(withBasePath('/api/auth/logout'), { method: 'POST' });
  } catch {
    // ignore — we still proceed to redirect/sign-out
  }
}

function Item({ onSelect }: { onSelect: () => void }) {
  return (
    <DropdownMenuItem
      className="flex items-center gap-2 text-destructive focus:text-destructive"
      onClick={onSelect}
    >
      <LogOut className="h-4 w-4" />
      <span>Sign out</span>
    </DropdownMenuItem>
  );
}

function ClerkSignOutItem() {
  const { signOut } = useClerk();
  const handleSignOut = () => {
    void (async () => {
      await clearLegacySession();
      // signOut clears the Clerk session cookie client-side and redirects.
      await signOut({ redirectUrl: withBasePath('/auth/login') });
    })();
  };
  return <Item onSelect={handleSignOut} />;
}

function LegacySignOutItem() {
  const router = useRouter();
  const handleSignOut = () => {
    void clearLegacySession().finally(() => {
      router.replace('/auth/login');
      router.refresh();
    });
  };
  return <Item onSelect={handleSignOut} />;
}

export function SignOutMenuItem() {
  return isClerkEnabled() ? <ClerkSignOutItem /> : <LegacySignOutItem />;
}
