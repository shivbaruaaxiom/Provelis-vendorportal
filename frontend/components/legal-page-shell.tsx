import type { ReactNode } from 'react';

import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

type Highlight = {
  label: string;
  value: string;
};

type Section = {
  title: string;
  body: string[];
};

type LegalPageShellProps = {
  title: string;
  eyebrow: string;
  description: string;
  lastUpdated: string;
  highlights: Highlight[];
  sections: Section[];
  asideTitle: string;
  asideBody: ReactNode;
};

export function LegalPageShell({
  title,
  eyebrow,
  description,
  lastUpdated,
  highlights,
  sections,
  asideTitle,
  asideBody,
}: LegalPageShellProps) {
  return (
    <main className="relative min-h-screen overflow-hidden bg-background">
      <div className="absolute inset-x-0 top-0 -z-10 h-80 bg-[radial-gradient(circle_at_top_left,rgba(166,32,109,0.16),transparent_45%),radial-gradient(circle_at_top_right,rgba(166,32,109,0.08),transparent_38%)]" />
      <div className="absolute inset-x-6 top-24 -z-10 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent" />

      <div className="mx-auto flex max-w-7xl flex-col gap-10 px-6 py-12 md:px-8 md:py-16">
        <section className="grid gap-6 lg:grid-cols-[minmax(0,1.65fr)_320px] lg:items-start">
          <Card className="border-primary/15 bg-card/95 shadow-xl shadow-primary/5 backdrop-blur-sm">
            <CardHeader className="gap-5">
              <div className="flex flex-wrap items-center gap-3">
                <Badge className="rounded-full px-3 py-1 text-[11px] uppercase tracking-[0.28em]">
                  {eyebrow}
                </Badge>
                <span className="text-sm text-muted-foreground">
                  Effective as of {lastUpdated}
                </span>
              </div>

              <div className="space-y-4">
                <CardTitle className="max-w-4xl text-4xl leading-tight font-semibold tracking-tight text-balance md:text-5xl">
                  {title}
                </CardTitle>
                <CardDescription className="max-w-3xl text-base leading-7 text-muted-foreground md:text-lg">
                  {description}
                </CardDescription>
              </div>
            </CardHeader>

            {highlights.length > 0 ? (
              <CardContent className="grid gap-4 sm:grid-cols-3">
                {highlights.map((highlight) => (
                  <div
                    key={highlight.label}
                    className="rounded-2xl border border-border/70 bg-background/75 p-4 shadow-sm"
                  >
                    <p className="text-xs font-medium uppercase tracking-[0.22em] text-muted-foreground">
                      {highlight.label}
                    </p>
                    <p className="mt-3 text-sm leading-6 text-foreground">
                      {highlight.value}
                    </p>
                  </div>
                ))}
              </CardContent>
            ) : null}
          </Card>

          <Card className="border-border/70 bg-card/85 shadow-lg shadow-primary/5 backdrop-blur-sm">
            <CardHeader>
              <CardTitle className="text-lg">{asideTitle}</CardTitle>
              <CardDescription className="text-sm leading-6 text-muted-foreground">
                {asideBody}
              </CardDescription>
            </CardHeader>
          </Card>
        </section>

        <section className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {sections.map((section, index) => (
            <Card
              key={section.title}
              className="border-border/70 bg-card/90 shadow-sm transition-transform duration-200 hover:-translate-y-1 hover:shadow-lg"
            >
              <CardHeader className="gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                    {String(index + 1).padStart(2, '0')}
                  </div>
                  <CardTitle className="text-xl leading-tight">{section.title}</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {section.body.map((paragraph) => (
                  <p
                    key={paragraph}
                    className="text-sm leading-7 text-foreground/85 md:text-[15px]"
                  >
                    {paragraph}
                  </p>
                ))}
              </CardContent>
            </Card>
          ))}
        </section>
      </div>
    </main>
  );
}
