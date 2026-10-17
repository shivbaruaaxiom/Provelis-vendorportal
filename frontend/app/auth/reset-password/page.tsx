'use client';

import { withBasePath } from '@/lib/base-path';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Lock } from 'lucide-react';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { FormInput } from '@/components/forms/FormInput';
import { Button } from '@/components/ui/button';
import {
  validatePasswordResetForm,
  validateVerificationCode,
  type FormValidationResult,
} from '@/lib/validation';

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const email = searchParams.get('email') ?? '';
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleVerifyCode = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!email) {
      setErrors({ submit: 'Start from Forgot Password to request a verification code.' });
      return;
    }
    if (!validateVerificationCode(code)) {
      setErrors({ code: 'Enter the 5 or 6 digit verification code from your email.' });
      return;
    }

    setErrors({});
    setIsLoading(true);

    try {
      const response = await fetch(withBasePath('/api/auth/reset-password/verify'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ email, otp: code }),
      });

      const payload = (await parseJsonSafely(response)) as
        | { reset_token?: string; detail?: string }
        | null;

      if (!response.ok || !payload?.reset_token) {
        throw new Error(payload?.detail || 'Unable to verify the code right now.');
      }

      setResetToken(payload.reset_token);
    } catch (error) {
      setErrors({
        submit:
          error instanceof Error ? error.message : 'Unable to verify the code right now.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async (event: React.FormEvent) => {
    event.preventDefault();

    const validation: FormValidationResult = validatePasswordResetForm(password, confirmPassword);
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }
    if (!resetToken) {
      setErrors({ submit: 'Verify your email code before setting a new password.' });
      return;
    }

    setErrors({});
    setIsLoading(true);

    try {
      const response = await fetch(withBasePath('/api/auth/reset-password/complete'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ reset_token: resetToken, password }),
      });

      const payload = (await parseJsonSafely(response)) as { detail?: string } | null;
      if (!response.ok) {
        throw new Error(payload?.detail || 'Unable to save the new password right now.');
      }

      setSubmitted(true);
    } catch (error) {
      setErrors({
        submit:
          error instanceof Error ? error.message : 'Unable to save the new password right now.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Create a new password"
      subtitle={
        email
          ? `Verify the code sent to ${email}, then choose a new password.`
          : 'Start from Forgot Password to request a verification code.'
      }
    >
      {submitted ? (
        <div className="space-y-4 text-sm text-muted-foreground">
          <p>Password updated successfully. Sign in with your new password.</p>
          <Button asChild className="w-full">
            <Link href="/auth/login">Return to sign in</Link>
          </Button>
        </div>
      ) : !resetToken ? (
        <form onSubmit={handleVerifyCode} className="space-y-4">
          <FormInput
            label="Verification code"
            type="text"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            error={errors.code}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            helperText="Enter the 5 or 6 digit code sent to your email."
            disabled={isLoading || !email}
          />
          {errors.submit && (
            <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {errors.submit}
            </div>
          )}
          <Button type="submit" className="w-full" disabled={isLoading || !email}>
            {isLoading ? 'Verifying...' : 'Verify code'}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => router.push(`/auth/forgot-password?email=${encodeURIComponent(email)}`)}
          >
            Request a new code
          </Button>
        </form>
      ) : (
        <form onSubmit={handleResetPassword} className="space-y-4">
          <FormInput
            label="New password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            icon={<Lock className="h-5 w-5" />}
            showPasswordToggle
            error={errors.password}
            disabled={isLoading}
            autoComplete="new-password"
          />
          <FormInput
            label="Confirm password"
            type="password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            showPasswordToggle
            error={errors.confirmPassword}
            disabled={isLoading}
            autoComplete="new-password"
          />
          {errors.submit && (
            <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {errors.submit}
            </div>
          )}
          <Button type="submit" className="w-full" disabled={isLoading}>
            {isLoading ? 'Saving password...' : 'Save new password'}
          </Button>
        </form>
      )}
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

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordForm />
    </Suspense>
  );
}
