"use client";

import { useAuth, useUser } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { LockIcon } from "@/components/aca/Icon";
import Spinner from "@/components/aca/Spinner";

interface Props {
  submissionId: number;
  submissionEmail: string;
  children: React.ReactNode;
}

export default function AuthGuard({ submissionId, submissionEmail, children }: Props) {
  const { isSignedIn, isLoaded } = useAuth();
  const { user } = useUser();
  const router = useRouter();

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      router.replace(`/vendor/auth/${submissionId}`);
    }
  }, [isLoaded, isSignedIn, submissionId, router]);

  if (!isLoaded) {
    return (
      <div className="min-h-screen bg-[var(--background)] flex items-center justify-center">
        <div className="flex items-center gap-3 text-[var(--foreground-soft)]">
          <Spinner size={16} className="text-[var(--brand-bright)]" />
          <span className="text-[13px]">Loading</span>
        </div>
      </div>
    );
  }

  if (!isSignedIn) return null;

  const userEmail = user?.primaryEmailAddress?.emailAddress ?? "";
  if (userEmail.toLowerCase() !== submissionEmail.toLowerCase()) {
    return (
      <div className="min-h-screen bg-[var(--background)] flex items-center justify-center px-6">
        <div className="ax-card-elev max-w-md w-full text-center space-y-4 px-8 py-10">
          <div className="mx-auto w-12 h-12 rounded-full bg-[var(--brand-soft)] text-[var(--brand-bright)] inline-flex items-center justify-center">
            <LockIcon size={24} />
          </div>
          <h2 className="text-[17px] font-semibold">Wrong account</h2>
          <p className="text-[13px] text-[var(--foreground-soft)] leading-relaxed">
            This agreement must be signed by{" "}
            <span className="text-[var(--foreground)]">{submissionEmail}</span>.
            You are signed in as <span className="text-[var(--foreground)]">{userEmail}</span>.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
