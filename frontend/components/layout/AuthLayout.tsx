import { ReactNode } from 'react';
import Image from 'next/image';
import axiomLogo from '@/assets/logo-axiom.webp';

interface AuthLayoutProps {
  children: ReactNode;
  title: string;
  subtitle?: string;
  showBgPattern?: boolean;
  topRightContent?: ReactNode;
  heroContent?: ReactNode;
}

export function AuthLayout({
  children,
  title,
  subtitle,
  showBgPattern = true,
  topRightContent,
  heroContent,
}: AuthLayoutProps) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-background px-4 sm:px-6 lg:px-8">
      {/* Subtle technical grid + one faint brand wash — restrained, not decorative */}
      {showBgPattern && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="ax-grid absolute inset-0 opacity-40 [mask-image:radial-gradient(ellipse_at_center,black,transparent_78%)]" />
          <div className="absolute -top-40 -left-40 h-[34rem] w-[34rem] rounded-full bg-primary/[0.05] blur-[120px]" />
        </div>
      )}

      {/* Top-right nav */}
      {topRightContent && (
        <div className="absolute top-4 right-4 z-20 sm:top-6 sm:right-6 lg:top-8 lg:right-10">
          {topRightContent}
        </div>
      )}

      {/* Main */}
      <main className="relative z-10 flex flex-1 items-center py-12 sm:py-16">
        <div className="mx-auto w-full max-w-[80rem]">
          <div className="grid w-full gap-10 lg:grid-cols-[1.15fr_420px] lg:items-center lg:gap-16 xl:gap-20">
            {/* Hero */}
            <section className="flex flex-col space-y-7 text-center lg:text-left">
              <div className="flex flex-col items-center gap-5 lg:items-start">
                <span className="ax-label text-primary">Axiom Global Technologies</span>

                <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
                  <Image
                    src={axiomLogo}
                    alt="Axiom Global Technologies"
                    width={180}
                    height={72}
                    className="h-12 w-auto"
                    priority
                  />
                </div>
              </div>

              <div className="space-y-4">
                <h1 className="ax-display text-4xl leading-[1.05] text-foreground sm:text-5xl lg:text-[3.5rem]">
                  {title}
                </h1>
                {subtitle && (
                  <p className="mx-auto max-w-xl text-base leading-relaxed text-muted-foreground lg:mx-0">
                    {subtitle}
                  </p>
                )}
              </div>

              {heroContent ? (
                <div className="mx-auto w-full max-w-2xl pt-1 lg:mx-0">{heroContent}</div>
              ) : null}
            </section>

            {/* Form card */}
            <div className="flex justify-center lg:justify-end">
              <div className="w-full rounded-xl border border-border bg-card p-8 shadow-sm sm:p-9">
                {children}
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 mx-auto w-full max-w-[80rem] px-1 py-6">
        <div className="flex flex-col items-center justify-between gap-3 border-t border-border pt-5 sm:flex-row">
          <p className="ax-label">
            &copy; {new Date().getFullYear()} Axiom Global Technologies
          </p>
          <p className="text-[11px] font-medium text-muted-foreground">All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
