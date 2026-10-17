'use client';

import Link from 'next/link';
import {
  ArrowLeft,
  ChevronDown,
  Building2,
  Calendar,
  ClipboardList,
  CircleDollarSign,
  Layers,
  MapPin,
  Tag,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Spinner } from '@/components/ui/spinner';
import { useJobDivaRequirement } from '@/features/jobdiva/axiom/hooks/use-jobdiva-requirement';
import {
  type JobRequirementDetail,
  type PipelineActivity,
  type PipelineStage,
} from '@/features/jobdiva/axiom/types';
import { requirementStatusChip, type RequirementStatus } from '@/lib/sourcing/mock';
import { STAGE_CHIP_CLASS, STAGE_LABEL } from '@/lib/sourcing/stages';
import { FindVendorsDialog } from '@/components/axiom/sourcing/find-vendors-dialog';
import { JobDescription } from '@/components/axiom/sourcing/job-description';

function StageChip({ stage }: { stage: PipelineStage }) {
  return (
    <span
      className={`inline-flex items-center border px-2 py-0.5 text-[11px] font-medium ${STAGE_CHIP_CLASS[stage]}`}
    >
      {STAGE_LABEL[stage]}
    </span>
  );
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString();
}

function fmtRate(value: number | null, freq: string | null, currency: string | null): string {
  if (value === null || value === 0) return '—';
  const cur = currency ? `${currency} ` : '';
  const suffix = freq ? `/${freq}` : '';
  return `${cur}${value}${suffix}`;
}

function CollapsibleSection({
  title,
  defaultOpen,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="group/cs">
      <CollapsibleTrigger className="flex w-full items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground transition-colors hover:text-foreground">
        <ChevronDown className="size-3.5 transition-transform group-data-[state=closed]/cs:-rotate-90" />
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent className="overflow-hidden data-[state=open]:animate-[ax-collapsible-down_220ms_ease-out] data-[state=closed]:animate-[ax-collapsible-up_180ms_ease-in]">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

function DetailRow({
  icon,
  label,
  value,
  valueClassName,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2">
      <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </dt>
      <dd className={`truncate text-right text-sm font-medium text-foreground ${valueClassName ?? ''}`}>
        {value}
      </dd>
    </div>
  );
}

interface Props {
  requirementId: string;
  initialData?: JobRequirementDetail;
  initialError?: string | null;
}

export function SourcingRequirementDetail({ requirementId, initialData, initialError }: Props) {
  const { data, isFetching, error } = useJobDivaRequirement(requirementId, initialData);
  const loadError = initialError || (error instanceof Error ? error.message : null);

  if (!data) {
    return (
      <Card className="border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
        {loadError ?? 'Job requirement not found.'}
      </Card>
    );
  }

  const r = data;
  const statusChip = requirementStatusChip(r.status as RequirementStatus);
  // JobDiva ships placeholder tokens like "(SKILLS TO BE ASSIGNED)" — never
  // surface that raw text to users.
  const skills = r.skills.filter((s) => !/skills?\s+to\s+be\s+assigned/i.test(s));

  return (
    <div className="space-y-3">
      {/* Single slim header row: back link · title · chips · client — the
       *  metric facts live in the Requirement Details panel, not in cards. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border pb-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Link
            href="/axiom/sourcing/requirements"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" />
            Requirements
          </Link>
          <span className="h-4 w-px bg-border" aria-hidden="true" />
          <h1 className="ax-display max-w-[32rem] truncate text-lg text-foreground">
            {r.title ?? 'Untitled requirement'}
          </h1>
          <span className="shrink-0 border border-border bg-muted px-2 py-0.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
            {r.region}
          </span>
          <span className={`shrink-0 border px-2.5 py-0.5 text-[11px] font-medium ${statusChip.className}`}>
            {statusChip.label}
          </span>
          <span className="hidden items-center gap-1.5 text-sm text-muted-foreground xl:inline-flex">
            <Building2 className="size-3.5 text-muted-foreground/70" />
            <span className="font-medium text-foreground">{r.client}</span>
            {r.division ? <span>· {r.division}</span> : null}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {isFetching ? (
            <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
              <Spinner className="size-3.5" /> Refreshing…
            </span>
          ) : null}
          <FindVendorsDialog requirementId={r.requirement_id} jobTitle={r.title} />
        </div>
      </div>

      {/* Two Column Layout */}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        {/* Main Column */}
        <div className="space-y-3 lg:col-span-2">
          {/* Job Description Card */}
          {r.job_description || r.submittal_instruction || r.remarks ? (
            <Card className="space-y-4 p-4 shadow-sm">
              {r.job_description ? (
                <CollapsibleSection title="Job description" defaultOpen>
                  <div className="mt-2 max-h-[28rem] overflow-y-auto pr-1">
                    <JobDescription text={r.job_description} />
                  </div>
                </CollapsibleSection>
              ) : null}

              {r.submittal_instruction ? (
                <CollapsibleSection title="Submittal instructions">
                  <div className="mt-2">
                    <JobDescription text={r.submittal_instruction} />
                  </div>
                </CollapsibleSection>
              ) : null}

              {r.remarks ? (
                <CollapsibleSection title="Remarks">
                  <div className="mt-2">
                    <JobDescription text={r.remarks} />
                  </div>
                </CollapsibleSection>
              ) : null}
            </Card>
          ) : null}

          {/* Pipeline Funnel / Sourcing Pipeline */}
          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-3">
                <h2 className="ax-label text-foreground">Candidate sourcing pipeline</h2>
                <span className="text-[11px] text-muted-foreground">
                  {r.pipeline_total} candidate{r.pipeline_total === 1 ? '' : 's'}
                </span>
              </div>
              {r.stage_counts.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {r.stage_counts.map((sc) => (
                    <span
                      key={sc.stage}
                      className={`inline-flex items-center gap-1.5 border px-2 py-0.5 text-[11px] font-medium ${STAGE_CHIP_CLASS[sc.stage]}`}
                    >
                      {STAGE_LABEL[sc.stage]}
                      <span className="font-semibold tabular-nums">{sc.count}</span>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            <Card className="overflow-hidden p-0 shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-2">Candidate</th>
                      <th className="px-3 py-2">Stage</th>
                      <th className="px-3 py-2">Submitted</th>
                      <th className="px-3 py-2">Interview</th>
                      <th className="px-3 py-2">Start / placement</th>
                      <th className="px-3 py-2">Recruiter</th>
                      <th className="px-3 py-2 text-right">Pay rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.activities.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">
                          No candidates in the pipeline for this job yet. Sync activities or
                          source from vendors to populate it.
                        </td>
                      </tr>
                    ) : (
                      r.activities.map((a: PipelineActivity, idx) => (
                        <tr
                          key={a.activity_id ?? `${a.candidate_id}-${idx}`}
                          className="border-b border-border/50 align-top transition-colors last:border-0 hover:bg-muted/30"
                        >
                          <td className="px-3 py-2">
                            <p className="font-semibold text-foreground">
                              {a.candidate_name ?? 'Unknown candidate'}
                            </p>
                            {a.candidate_email ? (
                              <p className="text-xs text-muted-foreground">{a.candidate_email}</p>
                            ) : null}
                          </td>
                          <td className="px-3 py-2">
                            <StageChip stage={a.stage} />
                            {a.stage === 'REJECTED' && a.reject_reason ? (
                              <p className="mt-1 text-[11px] text-muted-foreground">{a.reject_reason}</p>
                            ) : null}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-muted-foreground">
                            {fmtDate(a.submittal_date)}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">
                            <span className="tabular-nums">{fmtDate(a.interview_date)}</span>
                            {a.interview_type ? (
                              <p className="text-[11px]">{a.interview_type}</p>
                            ) : null}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">
                            <span className="tabular-nums">
                              {fmtDate(a.start_date ?? a.placement_date)}
                            </span>
                            {a.start_status ? (
                              <p className="text-[11px]">{a.start_status}</p>
                            ) : null}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">{a.recruiter_name ?? '—'}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                            {fmtRate(a.agreed_pay_rate, a.bill_frequency, a.currency)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </section>
        </div>

        {/* Sidebar */}
        <aside className="space-y-3 lg:col-span-1">
          {/* Details Card */}
          <Card className="overflow-hidden p-0 shadow-sm">
            <div className="border-b border-border/60 bg-muted/30 px-3 py-2">
              <p className="ax-label text-foreground">Requirement details</p>
            </div>
            <dl className="divide-y divide-border/40">
              <DetailRow
                icon={<Building2 className="size-3 text-muted-foreground" />}
                label="Client"
                value={r.client ?? '—'}
              />
              <DetailRow
                icon={<Building2 className="size-3 text-muted-foreground" />}
                label="Division"
                value={r.division ?? '—'}
              />
              <DetailRow
                icon={<Layers className="size-3 text-muted-foreground" />}
                label="JD Number"
                value={r.jobdiva_no ?? '—'}
                valueClassName="font-mono text-xs"
              />
              <DetailRow
                icon={<Tag className="size-3 text-muted-foreground" />}
                label="JobDiva Status"
                value={r.job_status ?? '—'}
              />
              <DetailRow
                icon={<MapPin className="size-3 text-muted-foreground" />}
                label="Location"
                value={r.location ?? '—'}
              />
              <DetailRow
                icon={<ClipboardList className="size-3 text-muted-foreground" />}
                label="Fills / Openings"
                value={`${r.fills ?? 0} / ${r.openings ?? 0}`}
              />
              <DetailRow
                icon={<CircleDollarSign className="size-3 text-muted-foreground" />}
                label="Bill Rate"
                value={r.bill_rate ?? '—'}
              />
              <DetailRow
                icon={<Calendar className="size-3 text-muted-foreground" />}
                label="Age (Days)"
                value={r.age_days === null ? '—' : `${r.age_days} days`}
              />
            </dl>
          </Card>

          {/* Skills Card */}
          <Card className="overflow-hidden p-0 shadow-sm">
            <div className="border-b border-border/60 bg-muted/30 px-3 py-2">
              <h2 className="ax-label text-foreground">Skills required</h2>
            </div>
            <div className="p-3">
              {skills.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {skills.map((s) => (
                    <span
                      key={s}
                      className="inline-block border border-primary/10 bg-primary/5 px-2.5 py-0.5 text-xs font-medium text-primary"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No specific skills assigned.</p>
              )}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
