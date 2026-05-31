import { ReactNode } from 'react';
import Image from 'next/image';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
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
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-[#fbfaff] px-4 sm:px-6 lg:px-8 dark:bg-[#0b0a0f]">
      {/* Dynamic Background Mesh */}
      {showBgPattern && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute top-1/2 left-1/2 h-[60rem] w-[60rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-purple-300/20 blur-[120px] dark:bg-purple-900/20" />
          <div className="absolute top-0 right-0 h-[40rem] w-[40rem] rounded-full bg-indigo-300/10 blur-[100px] dark:bg-indigo-900/20" />
          <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-[0.03] dark:opacity-[0.05]" />
        </div>
      )}

      {/* Top Nav Content */}
      {topRightContent && (
        <div className="absolute top-4 right-4 z-20 sm:top-6 sm:right-6 lg:top-8 lg:right-10">
          {topRightContent}
        </div>
      )}

      {/* Main content */}
      <main className="relative z-10 flex flex-1 items-center py-12 sm:py-16">
        <div className="mx-auto w-full max-w-[88rem] 2xl:max-w-[96rem]">
          <div className="grid w-full gap-10 lg:grid-cols-[1.2fr_440px] lg:items-center lg:gap-16 xl:gap-24 2xl:gap-32">
            {/* Left Hero Section */}
            <section className="flex flex-col space-y-6 text-center lg:text-left">
              <div className="space-y-5">
                <div className="flex flex-col items-center space-y-4 lg:items-start">
                  <Badge
                    variant="outline"
                    className="rounded-full border-primary/20 bg-primary/5 px-4 py-1 text-xs font-bold tracking-widest text-primary uppercase backdrop-blur-md transition-all hover:bg-primary/10"
                  >
                    <span className="mr-2 inline-block h-2 w-2 animate-pulse rounded-full bg-primary" />
                    Axiom Global Technologies
                  </Badge>

                  <div className="group relative rounded-3xl border border-white/60 bg-white/50 p-6 shadow-2xl backdrop-blur-xl transition-all duration-500 hover:scale-[1.02] hover:shadow-primary/20 dark:border-white/10 dark:bg-black/40">
                    <div className="absolute inset-0 rounded-3xl bg-gradient-to-br from-white/60 to-white/10 opacity-50 dark:from-white/10 dark:to-transparent" />
                    <Image
                      src={axiomLogo}
                      alt="Axiom Global Technologies"
                      width={180}
                      height={72}
                      className="relative z-10 h-14 w-auto drop-shadow-md transition-transform duration-500 group-hover:scale-105"
                      priority
                    />
                  </div>
                </div>

                <div className="space-y-4">
                  <h1 className="text-5xl leading-[1.05] font-black tracking-[-0.04em] text-slate-900 drop-shadow-sm sm:text-6xl lg:text-[4.5rem] dark:text-white">
                    {title}
                  </h1>
                  {subtitle && (
                    <p className="mx-auto max-w-xl text-base leading-relaxed font-medium text-slate-500 lg:mx-0 dark:text-slate-400">
                      {subtitle}
                    </p>
                  )}
                </div>
              </div>

              {heroContent ? (
                <div className="mx-auto w-full max-w-2xl pt-2 lg:mx-0">{heroContent}</div>
              ) : null}
            </section>

            {/* Right Login Section */}
            <div className="flex justify-center lg:justify-end">
              <Card className="relative w-full overflow-hidden rounded-[2.25rem] border border-white/40 bg-white/60 p-8 shadow-[0_20px_60px_rgb(0,0,0,0.05)] backdrop-blur-2xl transition-all duration-500 hover:shadow-[0_20px_70px_rgb(0,0,0,0.08)] sm:p-10 dark:border-white/10 dark:bg-slate-900/50 dark:shadow-[0_20px_60px_rgb(0,0,0,0.4)] dark:hover:shadow-[0_20px_70px_rgb(0,0,0,0.5)]">
                <div className="pointer-events-none absolute inset-0 rounded-[2.25rem] border-[1px] border-white/80 mix-blend-overlay dark:border-white/10" />
                <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/80 to-transparent opacity-70 dark:via-white/20" />
                <div className="relative z-10 w-full">{children}</div>
              </Card>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 mx-auto w-full max-w-[88rem] px-1 py-6 2xl:max-w-[96rem]">
        <div className="flex flex-col items-center justify-between gap-3 border-t border-black/5 pt-5 sm:flex-row dark:border-white/10">
          <p className="text-[11px] font-medium tracking-widest text-muted-foreground uppercase">
            &copy; {new Date().getFullYear()} Axiom Global Technologies
          </p>
          <p className="text-[11px] font-medium text-muted-foreground">
            All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}

