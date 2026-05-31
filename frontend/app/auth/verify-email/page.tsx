import Link from 'next/link';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Button } from '@/components/ui/button';

export default function VerifyEmailPage() {
  return (
    <AuthLayout
      title="Verify email"
      subtitle="Email verification is represented as a frontend step in this prototype."
    >
      <div className="space-y-4 text-sm text-muted-foreground">
        <p>
          After vendor sign-up, the portal would verify ownership before enabling invoice submission.
          The internal Axiom side does not use this step in the MVP.
        </p>
        <Button asChild className="w-full">
          <Link href="/auth/login">Back to sign in</Link>
        </Button>
      </div>
    </AuthLayout>
  );
}
