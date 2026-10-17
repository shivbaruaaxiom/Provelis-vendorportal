'use client';

import { withBasePath } from '@/lib/base-path';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Loader2, Lock, Mail, ShieldCheck } from 'lucide-react';
import { ProvelisLogo } from '@/components/common/ProvelisLogo';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { FormInput } from '@/components/forms/FormInput';
import { Button } from '@/components/ui/button';
import {
  getDefaultRouteForRole,
  NOT_PROVISIONED_REASON,
  SESSION_EXPIRED_REASON,
} from '@/lib/session';
import { isClerkEnabled } from '@/lib/clerk-config';
import { validateLoginForm, type FormValidationResult } from '@/lib/validation';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get('next');
  const reason = searchParams.get('reason');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    const validation: FormValidationResult = validateLoginForm(email, password);
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setIsLoading(true);

    try {
      const response = await fetch(withBasePath('/api/auth/login'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ email, password }),
      });

      const payload = (await parseJsonSafely(response)) as {
        portal_role?: 'vendor' | 'axiom';
        detail?: string;
      } | null;

      if (!response.ok || !payload?.portal_role) {
        throw new Error(
          payload?.detail || 'Unable to sign in right now. Please try again.'
        );
      }

      router.replace(nextPath || getDefaultRouteForRole(payload.portal_role));
      router.refresh();
    } catch (error) {
      setErrors({
        submit:
          error instanceof Error ? error.message : 'Unable to sign in. Please try again.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col bg-background px-4 sm:px-6">
      {/* Restrained technical grid — depth without decoration. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="ax-grid absolute inset-0 opacity-30 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
      </div>

      {/* Top bar: brand left, utilities right. No Axiom branding. */}
      <header className="relative z-10 flex items-center justify-between py-5">
        <ProvelisLogo size={32} />
        <div className="flex items-center gap-5 text-sm font-medium">
          <div className="text-muted-foreground transition-colors hover:text-foreground">
            <ThemeToggle />
          </div>
          <Link
            href="/eula"
            className="text-muted-foreground transition-colors hover:text-foreground"
          >
            EULA
          </Link>
          <Link
            href="/privacy-policy"
            className="text-muted-foreground transition-colors hover:text-foreground"
          >
            Privacy
          </Link>
        </div>
      </header>

      {/* Centered sign-in card. */}
      <main className="relative z-10 flex flex-1 items-center justify-center py-8">
        <div className="w-full max-w-[400px]">
          <div className="border border-border bg-card p-8 shadow-sm sm:p-9">
            {/* Header */}
            <div className="mb-7 space-y-2.5">
              <span className="ax-label text-primary">Sign in</span>
              <h1 className="ax-display text-3xl text-foreground">Continue to Provelis</h1>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Sign in to the vendor portal.
              </p>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-4">
              {reason === SESSION_EXPIRED_REASON && (
                <div className="flex items-start gap-2.5 border border-amber-200/60 bg-amber-50/70 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-900/30 dark:bg-amber-950/30 dark:text-amber-200">
                  <Lock className="mt-0.5 size-3.5 shrink-0" />
                  <span>Your session expired. Sign in again to continue.</span>
                </div>
              )}

              {reason === NOT_PROVISIONED_REASON && (
                <div className="flex items-start gap-2.5 border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive">
                  <Lock className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    That account isn&rsquo;t set up for the vendor portal yet. Contact your
                    administrator if you believe this is an error.
                  </span>
                </div>
              )}

              <div className="space-y-3.5">
                <FormInput
                  label="Email address"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  error={errors.email}
                  icon={<Mail className="h-5 w-5 text-muted-foreground" />}
                  autoComplete="email"
                  disabled={isLoading}
                  className="h-12 border border-border bg-muted/50 text-sm shadow-none transition-colors hover:bg-muted focus:border-primary/40 focus:bg-card focus-visible:ring-2 focus-visible:ring-primary/15"
                />

                <FormInput
                  label="Password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  error={errors.password}
                  icon={<Lock className="h-5 w-5 text-muted-foreground" />}
                  showPasswordToggle
                  autoComplete="current-password"
                  disabled={isLoading}
                  className="h-12 border border-border bg-muted/50 text-sm shadow-none transition-colors hover:bg-muted focus:border-primary/40 focus:bg-card focus-visible:ring-2 focus-visible:ring-primary/15"
                />
              </div>

              <div className="flex justify-end">
                <Link
                  href="/auth/forgot-password"
                  className="text-xs font-medium text-muted-foreground transition-colors hover:text-primary"
                >
                  Forgot password?
                </Link>
              </div>

              {errors.submit && (
                <div className="border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive">
                  {errors.submit}
                </div>
              )}

              <Button
                type="submit"
                className="group h-12 w-full gap-2 text-sm font-semibold shadow-sm transition-colors"
                disabled={isLoading}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  <>
                    Sign in
                    <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5" />
                  </>
                )}
              </Button>
            </form>

            {/* Clerk SSO (pilot) — only rendered when Clerk is configured. */}
            {isClerkEnabled() && (
              <div className="mt-6 space-y-3">
                <div className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  <span className="h-px flex-1 bg-border" />
                  or
                  <span className="h-px flex-1 bg-border" />
                </div>
                <Button
                  asChild
                  variant="outline"
                  className="h-12 w-full gap-2 text-sm font-semibold"
                >
                  <Link href="/sign-in">Sign in with Clerk</Link>
                </Button>
              </div>
            )}

            {/* Footer */}
            <div className="mt-7 flex items-center justify-center gap-2 border-t border-border pt-5 text-[13px] font-medium">
              <span className="text-muted-foreground">New here?</span>
              <Link
                href="/auth/signup"
                className="group inline-flex items-center gap-1 text-primary transition-colors hover:text-primary/80"
              >
                Request vendor access
                <ArrowRight className="size-3.5 transition-transform duration-300 group-hover:translate-x-0.5" />
              </Link>
            </div>
          </div>

          {/* Trust line under the card. */}
          <div className="mt-4 flex items-center justify-center gap-2 text-[12px] text-muted-foreground">
            <ShieldCheck className="size-3.5 shrink-0" />
            <span>Secured access — you only ever see your own organization&rsquo;s data.</span>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 py-6">
        <p className="ax-label text-center">
          &copy; {new Date().getFullYear()} Provelis
        </p>
      </footer>
    </div>
  );
}

async function parseJsonSafely(response: Response) {
  const text = await response.text();
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
