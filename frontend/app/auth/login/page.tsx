'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  ArrowUpRight,
  Loader2,
  Lock,
  Mail,
  ReceiptText,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { FormInput } from '@/components/forms/FormInput';
import { Button } from '@/components/ui/button';
import { getDefaultRouteForRole, SESSION_EXPIRED_REASON } from '@/lib/session';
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
      const response = await fetch('/api/auth/login', {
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
    <AuthLayout
      title="Vendor Portal"
      subtitle="A secure workspace for vendors to submit invoices against approved timesheets for assigned candidates and track billing activity."
      heroContent={
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700 fill-mode-both">
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
            {[
              {
                icon: ReceiptText,
                title: 'Submit Invoices',
                text: 'Create and submit invoices against approved timesheets.',
                label: 'Invoicing',
                accentText: 'text-indigo-600 dark:text-indigo-400',
                accentBg: 'bg-indigo-500',
                iconBg: 'bg-indigo-50 dark:bg-indigo-950/40',
                iconColor: 'text-indigo-600 dark:text-indigo-400',
                hoverEdge: 'group-hover:bg-indigo-500',
              },
              {
                icon: Users,
                title: 'Candidate Billing',
                text: 'Manage billing activity tied to the candidates assigned to your firm.',
                label: 'Billing',
                accentText: 'text-emerald-600 dark:text-emerald-400',
                accentBg: 'bg-emerald-500',
                iconBg: 'bg-emerald-50 dark:bg-emerald-950/40',
                iconColor: 'text-emerald-600 dark:text-emerald-400',
                hoverEdge: 'group-hover:bg-emerald-500',
              },
              {
                icon: ShieldCheck,
                title: 'Secure Access',
                text: 'Use one trusted sign-in to access invoice and payment workflow data.',
                label: 'Security',
                accentText: 'text-amber-600 dark:text-amber-400',
                accentBg: 'bg-amber-500',
                iconBg: 'bg-amber-50 dark:bg-amber-950/40',
                iconColor: 'text-amber-600 dark:text-amber-400',
                hoverEdge: 'group-hover:bg-amber-500',
              },
            ].map((item, i) => {
              const Icon = item.icon;
              const number = String(i + 1).padStart(2, '0');

              return (
                <div
                  key={item.title}
                  className="group relative isolate flex flex-col overflow-hidden rounded-[1.75rem] border border-black/5 bg-white/85 p-6 text-left shadow-[0_1px_2px_rgb(0,0,0,0.04),0_8px_32px_rgb(0,0,0,0.04)] backdrop-blur-xl transition-all duration-[600ms] ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform hover:-translate-y-1 hover:bg-white hover:shadow-[0_4px_8px_rgb(0,0,0,0.06),0_24px_56px_rgb(0,0,0,0.1)] dark:border-white/10 dark:bg-slate-900/60 dark:hover:bg-slate-900/85"
                  style={{ animationDelay: `${i * 100}ms` }}
                >
                  {/* Left edge accent bar — grows from a dot into a full line on hover */}
                  <span
                    className={`absolute left-0 top-6 h-6 w-[3px] rounded-r-full ${item.accentBg} opacity-30 transition-all duration-500 ease-out group-hover:top-0 group-hover:h-full group-hover:opacity-100`}
                    aria-hidden
                  />

                  {/* Watermark number — large monospace digit in the corner */}
                  <span
                    className="pointer-events-none absolute -right-2 -top-1 select-none font-mono text-[6rem] font-bold leading-none tracking-tighter text-slate-900/[0.025] transition-all duration-500 group-hover:text-slate-900/[0.04] dark:text-white/[0.04] dark:group-hover:text-white/[0.06]"
                    aria-hidden
                  >
                    {number}
                  </span>

                  {/* Top label row: monospace tag + arrow */}
                  <div className="relative z-10 flex items-center justify-between">
                    <div className="inline-flex items-center gap-2">
                      <span className={`size-1.5 rounded-full ${item.accentBg}`} />
                      <span
                        className={`font-mono text-[10px] font-semibold uppercase tracking-[0.2em] ${item.accentText}`}
                      >
                        {item.label} · {number}
                      </span>
                    </div>
                    <ArrowUpRight className="size-4 text-slate-400 opacity-0 transition-all duration-500 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100 dark:text-slate-500" />
                  </div>

                  {/* Icon */}
                  <div
                    className={`relative z-10 mt-6 flex size-12 items-center justify-center rounded-2xl ${item.iconBg} ring-1 ring-inset ring-black/[0.04] transition-transform duration-500 ease-out group-hover:scale-[1.06] dark:ring-white/[0.06]`}
                  >
                    <Icon className={`size-[22px] ${item.iconColor}`} />
                  </div>

                  {/* Title & description */}
                  <div className="relative z-10 mt-5 flex-1">
                    <p className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-white">
                      {item.title}
                    </p>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-slate-500 dark:text-slate-400">
                      {item.text}
                    </p>
                  </div>

                  {/* Bottom hairline — colored on hover */}
                  <div className="relative z-10 mt-6 h-px w-full bg-slate-200/70 dark:bg-white/[0.06]">
                    <span
                      className={`block h-px w-1/4 origin-left scale-x-0 ${item.accentBg} transition-transform duration-500 ease-out group-hover:scale-x-[3]`}
                      aria-hidden
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-2xl border border-white/60 dark:border-white/10 bg-white/40 dark:bg-black/30 p-6 backdrop-blur-xl shadow-md transition-all duration-500 hover:bg-white/60 dark:hover:bg-black/50 hover:shadow-lg">
            <p className="text-sm font-medium leading-relaxed text-slate-800 dark:text-slate-200 lg:max-w-xl">
              Sign in to review approved timesheets, prepare candidate-related invoices, and monitor
              billing progress inside your dedicated Vendor Portal workspace.
            </p>
          </div>
        </div>
      }
      topRightContent={
        <div className="flex items-center gap-5 text-sm font-medium">
          <div className="text-muted-foreground hover:text-foreground transition-colors">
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
            Privacy Policy
          </Link>
        </div>
      }
    >
      <div className="space-y-7">
        {/* Header */}
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/15 bg-primary/5 px-3 py-1">
            <span className="inline-block size-1.5 rounded-full bg-primary" />
            <span className="text-[10px] font-bold uppercase tracking-[0.3em] text-primary">
              Sign in
            </span>
          </div>
          <h2 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-[2.25rem]">
            Welcome back
          </h2>
          <p className="max-w-sm text-sm font-medium leading-relaxed text-slate-600 dark:text-slate-400">
            Continue to your invoice workspace.
          </p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {reason === SESSION_EXPIRED_REASON && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200/60 bg-amber-50/70 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-900/30 dark:bg-amber-950/30 dark:text-amber-200">
              <Lock className="mt-0.5 size-3.5 shrink-0" />
              <span>Your session expired. Sign in again to continue.</span>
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
              className="h-12 rounded-xl border border-transparent bg-slate-100/80 text-sm shadow-none transition-colors hover:bg-slate-200/60 focus:border-primary/40 focus:bg-white focus-visible:ring-2 focus-visible:ring-primary/15 dark:bg-slate-900/50 dark:hover:bg-slate-800/50 dark:focus:bg-slate-900 [&:-webkit-autofill]:[-webkit-box-shadow:0_0_0_30px_#f1f5f9_inset] dark:[&:-webkit-autofill]:[-webkit-box-shadow:0_0_0_30px_#0f172a_inset]"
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
              className="h-12 rounded-xl border border-transparent bg-slate-100/80 text-sm shadow-none transition-colors hover:bg-slate-200/60 focus:border-primary/40 focus:bg-white focus-visible:ring-2 focus-visible:ring-primary/15 dark:bg-slate-900/50 dark:hover:bg-slate-800/50 dark:focus:bg-slate-900 [&:-webkit-autofill]:[-webkit-box-shadow:0_0_0_30px_#f1f5f9_inset] dark:[&:-webkit-autofill]:[-webkit-box-shadow:0_0_0_30px_#0f172a_inset]"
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
            <div className="rounded-xl border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive">
              {errors.submit}
            </div>
          )}

          <Button
            type="submit"
            className="group h-12 w-full gap-2 rounded-xl text-sm font-semibold shadow-[0_6px_18px_rgb(147,51,234,0.22)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgb(147,51,234,0.32)] active:translate-y-0"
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

        {/* Footer */}
        <div className="flex items-center justify-center gap-2 border-t border-black/5 pt-5 text-[13px] font-medium dark:border-white/10">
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
    </AuthLayout>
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
