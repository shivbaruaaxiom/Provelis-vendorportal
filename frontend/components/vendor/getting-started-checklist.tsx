'use client';

import { withBasePath } from '@/lib/base-path';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Circle, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { VendorOnboardingData } from '@/lib/vendor-workspace';

interface GettingStartedChecklistProps {
  onboarding: VendorOnboardingData;
}

export function GettingStartedChecklist({ onboarding }: GettingStartedChecklistProps) {
  const [hidden, setHidden] = useState(false);

  if (hidden || onboarding.steps.length === 0) {
    return null;
  }

  async function handleDismiss() {
    setHidden(true);
    try {
      await fetch(withBasePath('/api/vendor/onboarding/dismiss'), { method: 'POST' });
    } catch {
      // Best-effort: the checklist also auto-hides once every step is complete,
      // so a failed dismiss is non-critical.
    }
  }

  const { completed_count, total_count, steps } = onboarding;

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 bg-muted/30 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Sparkles className="size-4" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">Getting started</p>
            <p className="text-[11px] text-muted-foreground">
              {completed_count} of {total_count} steps complete
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          className="rounded-md p-1 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-foreground"
          aria-label="Dismiss getting started checklist"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="h-1 w-full bg-muted">
        <div
          className="h-full bg-primary transition-all"
          style={{
            width: `${total_count > 0 ? (completed_count / total_count) * 100 : 0}%`,
          }}
        />
      </div>

      <ul className="divide-y divide-border/60">
        {steps.map((step) => (
          <li key={step.key} className="flex items-start gap-3 px-5 py-4">
            {step.complete ? (
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-500" />
            ) : (
              <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground/40" />
            )}
            <div className="min-w-0 flex-1">
              <p
                className={`text-sm font-medium ${
                  step.complete ? 'text-muted-foreground line-through' : 'text-foreground'
                }`}
              >
                {step.title}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{step.description}</p>
            </div>
            {!step.complete ? (
              <Button variant="outline" size="sm" asChild className="shrink-0 gap-1.5">
                <Link href={step.action_href}>
                  {step.action_label}
                  <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
