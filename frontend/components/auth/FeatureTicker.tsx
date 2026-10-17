'use client';

import { useEffect, useRef, useState, type ComponentType } from 'react';
import {
  Building2,
  ReceiptText,
  ShieldCheck,
  Users,
  Wallet,
  type LucideProps,
} from 'lucide-react';

/** Distinct line-art figure rendered behind each capability's icon — echoes the
 * Provelis "engine" glyphs (hexagon, node-burst, radial ring …). */
type FigureVariant = 'hexagon' | 'diamond' | 'pentagon' | 'sunburst' | 'network';

interface Capability {
  /** Mono eyebrow category, shown after the zero-padded step number. */
  label: string;
  title: string;
  /** Short mono subtitle under the title — the Provelis "engine" tagline style. */
  tagline: string;
  text: string;
  Icon: ComponentType<LucideProps>;
  figure: FigureVariant;
}

const CAPABILITIES: Capability[] = [
  {
    label: 'Compliance',
    title: 'Stay audit-ready',
    tagline: 'Insurance & document control',
    text: 'Keep insurance and compliance documents current, with automatic reminders before anything expires.',
    Icon: ShieldCheck,
    figure: 'hexagon',
  },
  {
    label: 'Invoicing',
    title: 'Track every invoice',
    tagline: 'Submission to approval',
    text: 'Build invoices from approved timesheets and follow each one from submission through review.',
    Icon: ReceiptText,
    figure: 'diamond',
  },
  {
    label: 'Onboarding',
    title: 'Get vendors live faster',
    tagline: 'Guided vendor setup',
    text: 'A guided setup brings new vendors and their organisation details onboard in a single, clear flow.',
    Icon: Building2,
    figure: 'pentagon',
  },
  {
    label: 'Payments',
    title: 'Full payment visibility',
    tagline: 'Approval to remittance',
    text: 'See exactly where every payment stands — approved, scheduled, or paid — without chasing anyone.',
    Icon: Wallet,
    figure: 'sunburst',
  },
  {
    label: 'Workforce',
    title: 'Manage your people',
    tagline: 'Assigned candidates & timesheets',
    text: 'Keep assigned candidates and their approved timesheets in view so billing always lines up.',
    Icon: Users,
    figure: 'network',
  },
];

const ROTATE_MS = 4500;

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(query.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

export function FeatureTicker() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (paused || reducedMotion) return;

    timerRef.current = setInterval(() => {
      setActive((current) => (current + 1) % CAPABILITIES.length);
    }, ROTATE_MS);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [paused, reducedMotion]);

  const current = CAPABILITIES[active];
  const ActiveIcon = current.Icon;
  const stepNumber = String(active + 1).padStart(2, '0');

  return (
    <div
      className="overflow-hidden rounded-xl border border-border bg-card shadow-sm transition-shadow duration-300 hover:shadow-md"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      {/* Featured capability — Provelis card anatomy: eyebrow, a floating
       * line-art figure, then title / mono tagline / description, stacked.
       * key={active} remounts the block so each child replays its entrance. */}
      <div className="p-6 sm:p-7">
        <div key={active}>
          {/* Eyebrow: zero-padded step number + category */}
          <div className="flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2 duration-500 fill-mode-both motion-reduce:animate-none">
            <span className="ax-label text-primary">{stepNumber}</span>
            <span className="ax-label text-muted-foreground">&middot; {current.label}</span>
          </div>

          {/* Floating figure: a per-capability line-art glyph (Provelis motif)
           * cradling the icon. The frame bobs continuously; a ring pulses on change. */}
          <div className="ax-float relative mt-5 flex size-16 items-center justify-center">
            <span
              aria-hidden
              className="ax-ring-pop pointer-events-none absolute inset-0 rounded-full bg-primary/25"
            />
            <CapabilityFigure variant={current.figure} />
            <ActiveIcon className="relative size-6 text-primary animate-in fade-in zoom-in-75 duration-500 delay-100 fill-mode-both motion-reduce:animate-none" />
          </div>

          <p className="mt-5 text-lg font-semibold leading-tight text-foreground animate-in fade-in slide-in-from-bottom-2 duration-500 delay-150 fill-mode-both motion-reduce:animate-none">
            {current.title}
          </p>
          <p className="ax-label mt-2 text-muted-foreground animate-in fade-in slide-in-from-bottom-2 duration-500 delay-200 fill-mode-both motion-reduce:animate-none">
            {current.tagline}
          </p>
          <p className="mt-3 max-w-md text-[13px] leading-relaxed text-muted-foreground animate-in fade-in slide-in-from-bottom-2 duration-500 delay-300 fill-mode-both motion-reduce:animate-none">
            {current.text}
          </p>
        </div>
      </div>

      {/* Step rail — one segment per capability. Active segment fills over the
       * rotate interval; click to jump. Hairline border keeps it calm. */}
      <div className="flex border-t border-border" role="tablist" aria-label="Portal capabilities">
        {CAPABILITIES.map((cap, i) => {
          const isActive = i === active;
          return (
            <button
              key={cap.label}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={cap.label}
              onClick={() => setActive(i)}
              className={`group relative flex-1 px-2 py-3 text-center transition-colors ${
                i > 0 ? 'border-l border-border' : ''
              } ${isActive ? '' : 'hover:bg-muted/40'}`}
            >
              <span
                className={`block truncate text-[10px] font-semibold uppercase tracking-wider transition-colors ${
                  isActive ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground'
                }`}
              >
                {cap.label}
              </span>
              {/* Track + animated fill */}
              <span className="mt-2 block h-0.5 w-full overflow-hidden bg-border/70">
                {isActive && (
                  <span
                    key={active}
                    className="ax-ticker-progress block h-full w-full origin-left bg-primary"
                    style={
                      { '--ax-ticker-duration': `${ROTATE_MS}ms` } as React.CSSProperties
                    }
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Polar → cartesian within the 0–100 viewBox, centred at (50, 50). Angle in
 * radians, 0 = right; we offset callers so 0 reads as "top" where it matters. */
function polar(angle: number, radius: number): [number, number] {
  return [50 + radius * Math.cos(angle), 50 + radius * Math.sin(angle)];
}

const SUNBURST_TICKS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i * Math.PI) / 6; // every 30°
  const [x1, y1] = polar(angle, 41);
  const [x2, y2] = polar(angle, 48);
  return { x1, y1, x2, y2 };
});

const NETWORK_NODES = Array.from({ length: 6 }, (_, i) => {
  const angle = (i * Math.PI) / 3 - Math.PI / 2; // every 60°, starting at top
  const [innerX, innerY] = polar(angle, 20); // line stops short of centre (icon sits there)
  const [x, y] = polar(angle, 40);
  return { innerX, innerY, x, y };
});

/** The line-art "engine" glyph behind each capability icon. Rendered as a faint
 * brand-purple frame so the centre stays clear for the icon. */
function CapabilityFigure({ variant }: { variant: FigureVariant }) {
  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden
      className="absolute inset-0 size-full text-primary"
      fill="none"
    >
      {variant === 'hexagon' && (
        <polygon
          points="50,6 88,28 88,72 50,94 12,72 12,28"
          fill="currentColor"
          fillOpacity={0.06}
          stroke="currentColor"
          strokeOpacity={0.35}
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
      )}

      {variant === 'diamond' && (
        <polygon
          points="50,5 95,50 50,95 5,50"
          fill="currentColor"
          fillOpacity={0.06}
          stroke="currentColor"
          strokeOpacity={0.35}
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
      )}

      {variant === 'pentagon' && (
        <polygon
          points="50,6 92,36 76,86 24,86 8,36"
          fill="currentColor"
          fillOpacity={0.06}
          stroke="currentColor"
          strokeOpacity={0.35}
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
      )}

      {variant === 'sunburst' && (
        <>
          <circle
            cx={50}
            cy={50}
            r={38}
            fill="currentColor"
            fillOpacity={0.06}
            stroke="currentColor"
            strokeOpacity={0.35}
            strokeWidth={2.5}
          />
          {SUNBURST_TICKS.map((t, i) => (
            <line
              key={i}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke="currentColor"
              strokeOpacity={0.45}
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          ))}
        </>
      )}

      {variant === 'network' && (
        <>
          {NETWORK_NODES.map((n, i) => (
            <line
              key={`l${i}`}
              x1={n.innerX}
              y1={n.innerY}
              x2={n.x}
              y2={n.y}
              stroke="currentColor"
              strokeOpacity={0.3}
              strokeWidth={2}
            />
          ))}
          {NETWORK_NODES.map((n, i) => (
            <circle
              key={`n${i}`}
              cx={n.x}
              cy={n.y}
              r={5}
              fill="currentColor"
              fillOpacity={0.12}
              stroke="currentColor"
              strokeOpacity={0.45}
              strokeWidth={2}
            />
          ))}
        </>
      )}
    </svg>
  );
}
