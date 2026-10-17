'use client';

import { withBasePath } from '@/lib/base-path';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Lock, Mail, UserRound } from 'lucide-react';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { FormInput } from '@/components/forms/FormInput';
import { Button } from '@/components/ui/button';
import { validatePasswordResetForm } from '@/lib/validation';

interface VendorSetupContext {
  email: string;
  full_name: string;
  vendor_name: string;
  role: string;
}

function VendorSetupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  const [context, setContext] = useState<VendorSetupContext | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pageError, setPageError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isComplete, setIsComplete] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function loadContext() {
      if (!token) {
        setPageError('Setup token is missing.');
        setIsLoading(false);
        return;
      }

      try {
        const response = await fetch(withBasePath(`/api/auth/vendor-setup?token=${encodeURIComponent(token)}`), {
          headers: { Accept: 'application/json' },
        });
        const payload = (await response.json()) as VendorSetupContext & { detail?: string };
        if (!response.ok) {
          throw new Error(payload.detail || 'Unable to validate setup link.');
        }

        if (isMounted) {
          setContext(payload);
        }
      } catch (loadError) {
        if (isMounted) {
          setPageError(
            loadError instanceof Error ? loadError.message : 'Unable to validate setup link.'
          );
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadContext();
    return () => {
      isMounted = false;
    };
  }, [token]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) {
      setPageError('Setup token is missing.');
      return;
    }

    const validation = validatePasswordResetForm(password, confirmPassword);
    if (!validation.isValid) {
      setFormError(Object.values(validation.errors)[0] ?? 'Please correct the form errors.');
      return;
    }

    setFormError(null);
    setIsSubmitting(true);

    try {
      const response = await fetch(withBasePath('/api/auth/vendor-setup'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          token,
          password,
        }),
      });

      if (!response.ok) {
        const payload = (await response.json()) as { detail?: string };
        throw new Error(payload.detail || 'Unable to complete setup.');
      }

      setIsComplete(true);
      setTimeout(() => {
        router.replace('/auth/login');
      }, 1200);
    } catch (submitError) {
      setFormError(
        submitError instanceof Error ? submitError.message : 'Unable to complete setup.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Set up your vendor access"
      subtitle="Create your password to activate your vendor portal login."
    >
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Validating your setup link...</p>
      ) : pageError ? (
        <div className="space-y-4">
          <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {pageError}
          </div>
          <Link href="/auth/login" className="text-sm text-primary hover:underline">
            Back to sign in
          </Link>
        </div>
      ) : isComplete ? (
        <div className="space-y-4">
          <div className="rounded-md bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400">
            Password set successfully. Redirecting to sign in...
          </div>
        </div>
      ) : context ? (
        <div className="space-y-6">
          <div className="rounded-xl border border-border bg-muted/30 p-4 text-sm">
            <div className="flex items-center gap-2 text-foreground">
              <UserRound className="h-4 w-4 text-muted-foreground" />
              <span>{context.full_name}</span>
            </div>
            <div className="mt-2 flex items-center gap-2 text-muted-foreground">
              <Mail className="h-4 w-4" />
              <span>{context.email}</span>
            </div>
            <p className="mt-3 text-muted-foreground">
              {context.vendor_name} / {context.role}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <FormInput
              label="New password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              icon={<Lock className="h-5 w-5" />}
              showPasswordToggle
              autoComplete="new-password"
              disabled={isSubmitting}
            />

            <FormInput
              label="Confirm password"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              icon={<Lock className="h-5 w-5" />}
              showPasswordToggle
              autoComplete="new-password"
              disabled={isSubmitting}
            />

            <p className="text-xs text-muted-foreground">
              Password must be at least 8 characters and include uppercase, lowercase, and a
              number.
            </p>

            {formError && (
              <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                {formError}
              </div>
            )}

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? 'Saving password...' : 'Activate account'}
            </Button>
          </form>
        </div>
      ) : null}
    </AuthLayout>
  );
}

export default function VendorSetupPage() {
  return (
    <Suspense fallback={null}>
      <VendorSetupForm />
    </Suspense>
  );
}
