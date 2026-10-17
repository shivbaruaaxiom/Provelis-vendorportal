'use client';

import { withBasePath } from '@/lib/base-path';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

type QuestionType = 'tags' | 'select' | 'multiselect' | 'number' | 'textarea';

interface SurveyQuestion {
  id: string;
  label: string;
  type: QuestionType;
  options?: string[] | null;
  required?: boolean;
  placeholder?: string | null;
  help_text?: string | null;
}

interface SurveyContext {
  vendor_name: string;
  already_responded: boolean;
  questions: SurveyQuestion[];
  answers?: Record<string, unknown> | null;
}

type AnswerValue = string | string[];

function toInitialAnswers(
  questions: SurveyQuestion[],
  prior?: Record<string, unknown> | null,
): Record<string, AnswerValue> {
  const out: Record<string, AnswerValue> = {};
  for (const q of questions) {
    const existing = prior?.[q.id];
    if (q.type === 'multiselect') {
      out[q.id] = Array.isArray(existing) ? (existing as string[]) : [];
    } else if (Array.isArray(existing)) {
      out[q.id] = (existing as string[]).join(', ');
    } else {
      out[q.id] = existing === undefined || existing === null ? '' : String(existing);
    }
  }
  return out;
}

function SurveyForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  const [context, setContext] = useState<SurveyContext | null>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    async function load() {
      if (!token) {
        setLoadError('This survey link is missing its token.');
        setLoading(false);
        return;
      }
      try {
        const res = await fetch(withBasePath(`/api/survey?token=${encodeURIComponent(token)}`), {
          headers: { Accept: 'application/json' },
        });
        const payload = (await res.json()) as SurveyContext & { detail?: string };
        if (!res.ok) throw new Error(payload.detail || 'Unable to load this survey.');
        setContext(payload);
        setAnswers(toInitialAnswers(payload.questions, payload.answers));
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Unable to load this survey.');
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [token]);

  function setValue(id: string, value: AnswerValue) {
    setAnswers((prev) => ({ ...prev, [id]: value }));
  }

  function toggleMulti(id: string, option: string) {
    setAnswers((prev) => {
      const current = Array.isArray(prev[id]) ? (prev[id] as string[]) : [];
      const next = current.includes(option)
        ? current.filter((v) => v !== option)
        : [...current, option];
      return { ...prev, [id]: next };
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!context || !token) return;

    const missing = context.questions.find((q) => {
      if (!q.required) return false;
      const v = answers[q.id];
      return Array.isArray(v) ? v.length === 0 : !String(v ?? '').trim();
    });
    if (missing) {
      setSubmitError(`Please answer: ${missing.label}`);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(withBasePath('/api/survey'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ token, answers }),
      });
      const payload = (await res.json().catch(() => ({}))) as { detail?: string };
      if (!res.ok) throw new Error(payload.detail || 'Unable to submit your response.');
      setDone(true);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit your response.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <Centered>
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </Centered>
    );
  }

  if (loadError) {
    return (
      <Centered>
        <Card className="max-w-md p-6 text-center text-sm text-destructive">{loadError}</Card>
      </Centered>
    );
  }

  if (done) {
    return (
      <Centered>
        <Card className="max-w-md p-8 text-center">
          <CheckCircle2 className="mx-auto mb-3 size-10 text-emerald-500" />
          <h1 className="text-lg font-semibold text-foreground">Thank you</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your availability has been recorded. We&rsquo;ll reach out first when a matching role
            opens. You can close this page.
          </p>
        </Card>
      </Centered>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10">
      <div className="mb-6">
        <p className="ax-label">Vendor availability</p>
        <h1 className="mt-1 text-2xl font-semibold text-foreground">
          {context?.vendor_name}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Tell us what candidates and skills you currently have available so we can match you to
          the right roles. Takes about two minutes.
        </p>
        {context?.already_responded ? (
          <p className="mt-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            You&rsquo;ve answered before — feel free to update your answers below.
          </p>
        ) : null}
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        {context?.questions.map((q) => (
          <Card key={q.id} className="gap-0 p-4">
            <label className="text-sm font-medium text-foreground">
              {q.label}
              {q.required ? <span className="ml-1 text-destructive">*</span> : null}
            </label>
            {q.help_text ? (
              <p className="mt-0.5 text-xs text-muted-foreground">{q.help_text}</p>
            ) : null}

            <div className="mt-2.5">
              {q.type === 'textarea' ? (
                <Textarea
                  rows={3}
                  value={String(answers[q.id] ?? '')}
                  placeholder={q.placeholder ?? ''}
                  onChange={(e) => setValue(q.id, e.target.value)}
                />
              ) : q.type === 'number' ? (
                <Input
                  type="number"
                  min={0}
                  value={String(answers[q.id] ?? '')}
                  placeholder={q.placeholder ?? ''}
                  onChange={(e) => setValue(q.id, e.target.value)}
                  className="max-w-[160px]"
                />
              ) : q.type === 'multiselect' || q.type === 'select' ? (
                <div className="flex flex-wrap gap-2">
                  {(q.options ?? []).map((opt) => {
                    const selected =
                      q.type === 'multiselect'
                        ? Array.isArray(answers[q.id]) &&
                          (answers[q.id] as string[]).includes(opt)
                        : answers[q.id] === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() =>
                          q.type === 'multiselect'
                            ? toggleMulti(q.id, opt)
                            : setValue(q.id, selected ? '' : opt)
                        }
                        className={cn(
                          'border px-3 py-1.5 text-sm transition-colors',
                          selected
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border bg-card text-muted-foreground hover:border-primary/40',
                        )}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <Input
                  type="text"
                  value={String(answers[q.id] ?? '')}
                  placeholder={q.placeholder ?? ''}
                  onChange={(e) => setValue(q.id, e.target.value)}
                />
              )}
            </div>
          </Card>
        ))}

        {submitError ? <p className="text-sm text-destructive">{submitError}</p> : null}

        <div className="flex justify-end">
          <Button type="submit" disabled={submitting}>
            {submitting ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
            {context?.already_responded ? 'Update my answers' : 'Submit'}
          </Button>
        </div>
      </form>
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">{children}</div>
  );
}

export default function VendorSurveyPage() {
  return (
    <Suspense
      fallback={
        <Centered>
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </Centered>
      }
    >
      <SurveyForm />
    </Suspense>
  );
}
