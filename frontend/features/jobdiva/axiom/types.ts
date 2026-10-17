export type JobRequirementStatus =
  | 'OPEN'
  | 'SOURCING'
  | 'UNDERFILLED'
  | 'FILLED'
  | 'CLOSED';

export type JobDivaRegion = 'USA' | 'INDIA';
export type SyncRegionArg = JobDivaRegion | 'ALL';

export interface JobRequirementItem {
  requirement_id: string;
  job_id: string;
  region: JobDivaRegion;
  jobdiva_no: string | null;
  title: string | null;
  client: string | null;
  division: string | null;
  location: string | null;
  openings: number | null;
  fills: number | null;
  submitted: number;
  interviewing: number;
  status: JobRequirementStatus;
  age_days: number | null;
  bill_rate: string | null;
  skills: string[];
}

export interface JobRequirementSummary {
  total: number;
  total_openings: number;
  total_fills: number;
  underfilled: number;
}

export interface JobRequirementListResponse {
  requirements: JobRequirementItem[];
  summary: JobRequirementSummary;
}

export interface JobRequirementSyncRegionResult {
  region: string;
  fetched: number;
  upserted: number;
  failed: number;
  error: string | null;
}

export interface JobRequirementSyncResponse {
  results: JobRequirementSyncRegionResult[];
}

export interface ActivitySyncResponse {
  results: JobRequirementSyncRegionResult[];
  window_days: number;
}

export interface SourcingQueueItem {
  requirement_id: string;
  job_id: string;
  region: JobDivaRegion;
  title: string | null;
  client: string | null;
  location: string | null;
  openings: number | null;
  fills: number | null;
  submitted: number;
  interviewing: number;
  status: JobRequirementStatus;
  reason: string;
  outreach_count: number;
  last_outreach_at: string | null;
}

export interface SourcingQueueSummary {
  total: number;
  awaiting_outreach: number;
  outreach_sent: number;
}

export interface SourcingQueueResponse {
  items: SourcingQueueItem[];
  summary: SourcingQueueSummary;
}

export type PipelineStage =
  | 'SOURCED'
  | 'SUBMITTED'
  | 'INTERVIEW'
  | 'HIRED'
  | 'PLACED'
  | 'ENDED'
  | 'REJECTED';

export interface PipelineActivity {
  activity_id: string | null;
  candidate_id: string | null;
  candidate_name: string | null;
  candidate_email: string | null;
  stage: PipelineStage;
  submittal_date: string | null;
  internal_submittal_flag: boolean | null;
  external_submittal_flag: boolean | null;
  interview_flag: boolean | null;
  interview_date: string | null;
  interview_schedule_date: string | null;
  interview_type: string | null;
  interview_timezone_id: string | null;
  hire_flag: boolean | null;
  hire_history: string | null;
  start_status: string | null;
  start_date: string | null;
  end_date: string | null;
  placement_date: string | null;
  reject_flag: boolean | null;
  reject_reason: string | null;
  termination_date: string | null;
  termination_reason: string | null;
  recruiter_name: string | null;
  sales_name: string | null;
  agreed_bill_rate: number | null;
  agreed_pay_rate: number | null;
  bill_frequency: string | null;
  currency: string | null;
  vms_status: string | null;
  performance_code: string | null;
  date_updated: string | null;
}

export interface PipelineStageCount {
  stage: PipelineStage;
  count: number;
}

export interface ActivityListItem {
  activity_id: string | null;
  requirement_id: string | null;
  region: JobDivaRegion;
  job_id: string | null;
  job_title: string | null;
  job_reference_number: string | null;
  candidate_name: string | null;
  candidate_email: string | null;
  company_name: string | null;
  stage: PipelineStage;
  submittal_date: string | null;
  interview_date: string | null;
  start_date: string | null;
  recruiter_name: string | null;
  date_updated: string | null;
}

export interface ActivityListResponse {
  activities: ActivityListItem[];
  total: number;
  stage_counts: PipelineStageCount[];
}

export interface JobRequirementDetail {
  requirement_id: string;
  job_id: string;
  region: JobDivaRegion;
  jobdiva_no: string | null;
  title: string | null;
  client: string | null;
  division: string | null;
  location: string | null;
  openings: number | null;
  fills: number | null;
  status: JobRequirementStatus;
  age_days: number | null;
  bill_rate: string | null;
  skills: string[];
  job_status: string | null;
  issue_date: string | null;
  job_description: string | null;
  remarks: string | null;
  submittal_instruction: string | null;
  pipeline_total: number;
  stage_counts: PipelineStageCount[];
  activities: PipelineActivity[];
}
