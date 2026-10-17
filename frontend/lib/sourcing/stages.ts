import { type PipelineStage } from '@/features/jobdiva/axiom/types';

export const STAGE_CHIP_CLASS: Record<PipelineStage, string> = {
  SOURCED: 'border-border bg-muted text-muted-foreground',
  SUBMITTED: 'border-sky-200 bg-sky-50 text-sky-700',
  INTERVIEW: 'border-amber-200 bg-amber-50 text-amber-700',
  HIRED: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  PLACED: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  ENDED: 'border-border bg-muted text-muted-foreground',
  REJECTED: 'border-red-200 bg-red-50 text-red-700',
};

export const STAGE_LABEL: Record<PipelineStage, string> = {
  SOURCED: 'Sourced',
  SUBMITTED: 'Submitted',
  INTERVIEW: 'Interview',
  HIRED: 'Hired',
  PLACED: 'Placed',
  ENDED: 'Ended',
  REJECTED: 'Rejected',
};

export const STAGE_ORDER: PipelineStage[] = [
  'SOURCED',
  'SUBMITTED',
  'INTERVIEW',
  'HIRED',
  'PLACED',
  'ENDED',
  'REJECTED',
];
