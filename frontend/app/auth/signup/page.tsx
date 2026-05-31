'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Building2, Lock, Mail, User } from 'lucide-react';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { FormInput } from '@/components/forms/FormInput';
import { Button } from '@/components/ui/button';
import { validateSignUpForm, type FormValidationResult } from '@/lib/validation';

export default function SignUpPage() {
  const [name, setName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();

    const validation: FormValidationResult = validateSignUpForm(
      email,
      password,
      confirmPassword,
      companyName,
      termsAccepted
    );

    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSubmitted(true);
  };

  if (submitted) {
    return (
      <AuthLayout
        title="Vendor access requested"
        subtitle="A verification step has been staged for this frontend prototype."
      >
        <div className="space-y-4 text-sm text-muted-foreground">
          <p>
            Request created for <span className="font-medium text-foreground">{name || email}</span> at{' '}
            <span className="font-medium text-foreground">{companyName}</span>.
          </p>
          <p>
            In the MVP this would move to email verification and onboarding review. For now, continue
            to the verification screen.
          </p>
          <Button asChild className="w-full">
            <Link href="/auth/verify-email">Continue</Link>
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Request vendor access"
      subtitle="Vendor users can register for billing submission and tracking. Axiom internal users should use the sign-in flow."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <FormInput
          label="Your name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          icon={<User className="h-5 w-5" />}
        />
        <FormInput
          label="Company name"
          value={companyName}
          onChange={(event) => setCompanyName(event.target.value)}
          icon={<Building2 className="h-5 w-5" />}
          error={errors.companyName}
        />
        <FormInput
          label="Email address"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          icon={<Mail className="h-5 w-5" />}
          error={errors.email}
        />
        <FormInput
          label="Password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          icon={<Lock className="h-5 w-5" />}
          showPasswordToggle
          error={errors.password}
        />
        <FormInput
          label="Confirm password"
          type="password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          showPasswordToggle
          error={errors.confirmPassword}
        />

        <label className="flex items-start gap-3 rounded-xl border border-border p-4 text-sm">
          <input
            type="checkbox"
            checked={termsAccepted}
            onChange={(event) => setTermsAccepted(event.target.checked)}
            className="mt-0.5 accent-primary"
          />
          <span className="text-muted-foreground">
            I confirm this account will be used for vendor invoice submission, attachment upload,
            invoice status tracking, and support ticket communication.
          </span>
        </label>
        {errors.terms && <p className="text-sm text-destructive">{errors.terms}</p>}

        <Button type="submit" className="w-full">
          Request access
        </Button>

        <p className="text-center text-sm text-muted-foreground">
          Already onboarded?{' '}
          <Link href="/auth/login" className="text-primary hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
