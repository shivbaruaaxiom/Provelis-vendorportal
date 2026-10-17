import { AlertTriangle, Check, Circle, Clock3 } from 'lucide-react';

type PaymentTimelineStageState = 'completed' | 'current' | 'upcoming' | 'blocked';

type PaymentTimelineStage = {
  key: string;
  label: string;
  state: PaymentTimelineStageState;
  occurred_at?: string | null;
};

interface PaymentTimelineProps {
  stages: PaymentTimelineStage[];
}

function formatStageDate(value: string | null | undefined) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toLocaleDateString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

const CIRCLE_STYLES: Record<PaymentTimelineStageState, string> = {
  completed: 'border-emerald-500 bg-emerald-500 text-white',
  current: 'border-indigo-500 bg-indigo-50 text-indigo-600 ring-4 ring-indigo-100',
  upcoming: 'border-border bg-card text-muted-foreground',
  blocked: 'border-amber-400 bg-amber-50 text-amber-600 ring-4 ring-amber-100',
};

const LABEL_STYLES: Record<PaymentTimelineStageState, string> = {
  completed: 'text-foreground',
  current: 'text-indigo-700 font-semibold',
  upcoming: 'text-muted-foreground',
  blocked: 'text-amber-700 font-semibold',
};

function StageIcon({ state }: { state: PaymentTimelineStageState }) {
  if (state === 'completed') {
    return <Check className="size-4" />;
  }
  if (state === 'current') {
    return <Clock3 className="size-4" />;
  }
  if (state === 'blocked') {
    return <AlertTriangle className="size-4" />;
  }
  return <Circle className="size-2.5" />;
}

export function PaymentTimeline({ stages }: PaymentTimelineProps) {
  if (stages.length === 0) {
    return null;
  }

  return (
    <ol className="flex items-start">
      {stages.map((stage, index) => {
        const isReached = stage.state === 'completed' || stage.state === 'current';
        const dateLabel = formatStageDate(stage.occurred_at);

        return (
          <li
            key={stage.key}
            className="relative flex flex-1 flex-col items-center px-1 text-center"
          >
            {index > 0 ? (
              <span
                aria-hidden
                className={`absolute left-[-50%] right-1/2 top-5 h-0.5 ${
                  isReached ? 'bg-emerald-500' : 'bg-border'
                }`}
              />
            ) : null}
            <span
              className={`relative z-10 flex size-10 items-center justify-center rounded-full border ${CIRCLE_STYLES[stage.state]}`}
            >
              <StageIcon state={stage.state} />
            </span>
            <span className={`mt-2 text-xs leading-tight sm:text-sm ${LABEL_STYLES[stage.state]}`}>
              {stage.label}
            </span>
            <span className="mt-1 min-h-4 text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              {dateLabel ?? ''}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
