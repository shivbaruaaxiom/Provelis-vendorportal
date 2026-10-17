'use client';

import { withBasePath } from '@/lib/base-path';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Mail } from 'lucide-react';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { FormInput } from '@/components/forms/FormInput';
import { Button } from '@/components/ui/button';
import { validateEmail } from '@/lib/validation';

function ForgotPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState(searchParams.get('email') ?? '');
  const [submitted, setSubmitted] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!email.trim()) {
      setErrors({ email: 'Email is required' });
      return;
    }
    if (!validateEmail(email)) {
      setErrors({ email: 'Please enter a valid email address' });
      return;
    }

    setErrors({});
    setIsLoading(true);

    try {
      const response = await fetch(withBasePath('/api/auth/forgot-password'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ email }),
      });

      const payload = (await parseJsonSafely(response)) as
        | { email?: string; detail?: string }
        | null;

      if (!response.ok || !payload?.email) {
        throw new Error(payload?.detail || 'Unable to send a verification code right now.');
      }

      setEmail(payload.email);
      setSubmitted(true);
    } catch (error) {
      setErrors({
        submit:
          error instanceof Error
            ? error.message
            : 'Unable to send a verification code right now.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Reset portal password"
      subtitle="Enter your registered vendor or Axiom internal email to receive a verification code."
    >
      {submitted ? (
        <div className="space-y-4 text-sm text-muted-foreground">
          <p>
            A verification code was sent to{' '}
            <span className="font-medium text-foreground">{email}</span>.
          </p>
          <Button
            className="w-full"
            onClick={() => router.push(`/auth/reset-password?email=${encodeURIComponent(email)}`)}
          >
            Enter verification code
          </Button>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => {
              setSubmitted(false);
            }}
          >
            Use a different email
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <FormInput
            label="Email address"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            icon={<Mail className="h-5 w-5" />}
            error={errors.email}
            disabled={isLoading}
            autoComplete="email"
          />
          {errors.submit && (
            <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {errors.submit}
            </div>
          )}
          <Button type="submit" className="w-full" disabled={isLoading}>
            {isLoading ? 'Sending code...' : 'Send verification code'}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            Remembered it?{' '}
            <Link href="/auth/login" className="text-primary hover:underline">
              Return to sign in
            </Link>
          </p>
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

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ForgotPasswordForm />
    </Suspense>
  );
}
