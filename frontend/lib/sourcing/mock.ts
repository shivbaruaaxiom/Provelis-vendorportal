/**
 * Candidate Sourcing — MOCK data and shared helpers.
 *
 * SCREENS-FIRST PHASE: every value here is hard-coded so the Sourcing pages
 * render without a backend. When we add the tables + JobDiva sync, these
 * types stay and the mock loaders get replaced by real server fetches.
 *
 * Data model preview (mirrors the planned tables):
 *   - jobdiva_jobs        -> SourcingRequirement (openings vs fills, pipeline)
 *   - sourcing_runs       -> the UNDERFILLED decision shown in the queue
 *   - vendor_specializations -> "suggested vendors" for a requirement
 *   - vendor_outreach     -> OutreachEmail
 *   - vendor_submissions  -> VendorSubmission
 */

export type RequirementStatus = 'OPEN' | 'SOURCING' | 'UNDERFILLED' | 'FILLED' | 'CLOSED';
export type OutreachStatus = 'QUEUED' | 'SENT' | 'DELIVERED' | 'OPENED' | 'REPLIED' | 'BOUNCED';
export type SubmissionStatus = 'NEW' | 'IN_REVIEW' | 'PUSHED_TO_JOBDIVA' | 'REJECTED';

export interface SourcingRequirement {
  requirement_id: string;
  jobdiva_no: string; // e.g. 26-01232
  title: string;
  client: string;
  division: string;
  location: string;
  region: 'USA' | 'INDIA';
  openings: number;
  fills: number;
  /** active candidates submitted to the job order (from jobdiva_activities) */
  submitted: number;
  /** candidates currently interviewing */
  interviewing: number;
  status: RequirementStatus;
  age_days: number;
  bill_rate: string;
  skills: string[];
}

export interface UnderfilledRole {
  requirement_id: string;
  jobdiva_no: string;
  title: string;
  client: string;
  location: string;
  openings: number;
  fills: number;
  submitted: number;
  /** human reason the evaluator flagged this role */
  reason: string;
  suggested_vendor_count: number;
  /** null = not yet sourced; otherwise last action timestamp label */
  last_sourced: string | null;
  status: 'AWAITING_OUTREACH' | 'OUTREACH_SENT';
}

export interface OutreachEmail {
  outreach_id: string;
  vendor_name: string;
  requirement_title: string;
  jobdiva_no: string;
  sent_at: string;
  status: OutreachStatus;
  candidates_received: number;
}

export interface VendorSubmission {
  submission_id: string;
  candidate_name: string;
  vendor_name: string;
  requirement_title: string;
  jobdiva_no: string;
  submitted_at: string;
  match_score: number; // 0-100
  status: SubmissionStatus;
}

/* ------------------------------------------------------------------ */
/* Chip styling — small, squared tags consistent with existing pages.  */
/* ------------------------------------------------------------------ */

const CHIP_BASE = 'inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium';

export function requirementStatusChip(status: RequirementStatus): { label: string; className: string } {
  switch (status) {
    case 'UNDERFILLED':
      return { label: 'Underfilled', className: `${CHIP_BASE} border-red-200 bg-red-50 text-red-700` };
    case 'SOURCING':
      return { label: 'Sourcing', className: `${CHIP_BASE} border-amber-200 bg-amber-50 text-amber-700` };
    case 'OPEN':
      return { label: 'Open', className: `${CHIP_BASE} border-sky-200 bg-sky-50 text-sky-700` };
    case 'FILLED':
      return { label: 'Filled', className: `${CHIP_BASE} border-emerald-200 bg-emerald-50 text-emerald-700` };
    case 'CLOSED':
    default:
      return { label: 'Closed', className: `${CHIP_BASE} border-border bg-muted text-muted-foreground` };
  }
}

export function outreachStatusChip(status: OutreachStatus): { label: string; className: string } {
  switch (status) {
    case 'REPLIED':
      return { label: 'Replied', className: `${CHIP_BASE} border-emerald-200 bg-emerald-50 text-emerald-700` };
    case 'OPENED':
      return { label: 'Opened', className: `${CHIP_BASE} border-sky-200 bg-sky-50 text-sky-700` };
    case 'DELIVERED':
      return { label: 'Delivered', className: `${CHIP_BASE} border-border bg-muted text-foreground` };
    case 'SENT':
      return { label: 'Sent', className: `${CHIP_BASE} border-border bg-muted text-muted-foreground` };
    case 'QUEUED':
      return { label: 'Queued', className: `${CHIP_BASE} border-amber-200 bg-amber-50 text-amber-700` };
    case 'BOUNCED':
    default:
      return { label: 'Bounced', className: `${CHIP_BASE} border-red-200 bg-red-50 text-red-700` };
  }
}

export function submissionStatusChip(status: SubmissionStatus): { label: string; className: string } {
  switch (status) {
    case 'PUSHED_TO_JOBDIVA':
      return { label: 'Pushed to JobDiva', className: `${CHIP_BASE} border-emerald-200 bg-emerald-50 text-emerald-700` };
    case 'IN_REVIEW':
      return { label: 'In review', className: `${CHIP_BASE} border-sky-200 bg-sky-50 text-sky-700` };
    case 'NEW':
      return { label: 'New', className: `${CHIP_BASE} border-amber-200 bg-amber-50 text-amber-700` };
    case 'REJECTED':
    default:
      return { label: 'Rejected', className: `${CHIP_BASE} border-border bg-muted text-muted-foreground` };
  }
}

export function scoreColor(score: number): string {
  if (score >= 80) return 'text-emerald-600';
  if (score >= 60) return 'text-amber-600';
  return 'text-muted-foreground';
}

/* ------------------------------------------------------------------ */
/* MOCK DATA                                                           */
/* ------------------------------------------------------------------ */

export const MOCK_REQUIREMENTS: SourcingRequirement[] = [
  {
    requirement_id: 'req-1001',
    jobdiva_no: '26-01232',
    title: 'Senior DevOps Engineer (Kubernetes)',
    client: 'Northwind Health',
    division: 'Cloud Platform',
    location: 'San Francisco, CA',
    region: 'USA',
    openings: 3,
    fills: 0,
    submitted: 0,
    interviewing: 0,
    status: 'UNDERFILLED',
    age_days: 12,
    bill_rate: '$95–120/hr',
    skills: ['Kubernetes', 'Terraform', 'AWS', 'Go'],
  },
  {
    requirement_id: 'req-1002',
    jobdiva_no: '26-01244',
    title: 'Principal ML Engineer',
    client: 'Contoso Analytics',
    division: 'AI Research',
    location: 'Remote (US)',
    region: 'USA',
    openings: 2,
    fills: 0,
    submitted: 1,
    interviewing: 0,
    status: 'UNDERFILLED',
    age_days: 18,
    bill_rate: '$130–160/hr',
    skills: ['PyTorch', 'LLMs', 'CUDA', 'MLOps'],
  },
  {
    requirement_id: 'req-1003',
    jobdiva_no: '26-01251',
    title: 'SAP FICO Consultant',
    client: 'Fabrikam Manufacturing',
    division: 'ERP',
    location: 'Austin, TX',
    region: 'USA',
    openings: 1,
    fills: 0,
    submitted: 2,
    interviewing: 1,
    status: 'SOURCING',
    age_days: 6,
    bill_rate: '$85–105/hr',
    skills: ['SAP FICO', 'S/4HANA'],
  },
  {
    requirement_id: 'req-1004',
    jobdiva_no: '26-01260',
    title: 'React Frontend Developer',
    client: 'Northwind Health',
    division: 'Patient Portal',
    location: 'Remote (US)',
    region: 'USA',
    openings: 4,
    fills: 2,
    submitted: 6,
    interviewing: 3,
    status: 'SOURCING',
    age_days: 9,
    bill_rate: '$70–90/hr',
    skills: ['React', 'TypeScript', 'Next.js'],
  },
  {
    requirement_id: 'req-1005',
    jobdiva_no: '26-01219',
    title: 'QA Automation Engineer',
    client: 'Tailspin Toys',
    division: 'Quality',
    location: 'Hyderabad, IN',
    region: 'INDIA',
    openings: 2,
    fills: 2,
    submitted: 5,
    interviewing: 0,
    status: 'FILLED',
    age_days: 24,
    bill_rate: '₹1,400–1,800/hr',
    skills: ['Selenium', 'Playwright', 'Python'],
  },
  {
    requirement_id: 'req-1006',
    jobdiva_no: '26-01277',
    title: 'Embedded Firmware Engineer',
    client: 'Adventure Works',
    division: 'IoT',
    location: 'San Jose, CA',
    region: 'USA',
    openings: 1,
    fills: 0,
    submitted: 0,
    interviewing: 0,
    status: 'OPEN',
    age_days: 2,
    bill_rate: '$100–125/hr',
    skills: ['C', 'RTOS', 'ARM Cortex'],
  },
];

export const MOCK_UNDERFILLED: UnderfilledRole[] = [
  {
    requirement_id: 'req-1001',
    jobdiva_no: '26-01232',
    title: 'Senior DevOps Engineer (Kubernetes)',
    client: 'Northwind Health',
    location: 'San Francisco, CA',
    openings: 3,
    fills: 0,
    submitted: 0,
    reason: '0 of 3 filled · no submittals in 12 days',
    suggested_vendor_count: 7,
    last_sourced: null,
    status: 'AWAITING_OUTREACH',
  },
  {
    requirement_id: 'req-1002',
    jobdiva_no: '26-01244',
    title: 'Principal ML Engineer',
    client: 'Contoso Analytics',
    location: 'Remote (US)',
    openings: 2,
    fills: 0,
    submitted: 1,
    reason: 'Below target pipeline (1 of 4 needed) · 18 days open',
    suggested_vendor_count: 4,
    last_sourced: '2 days ago',
    status: 'OUTREACH_SENT',
  },
  {
    requirement_id: 'req-1006',
    jobdiva_no: '26-01277',
    title: 'Embedded Firmware Engineer',
    client: 'Adventure Works',
    location: 'San Jose, CA',
    openings: 1,
    fills: 0,
    submitted: 0,
    reason: 'Specialized skill set · no internal candidates matched',
    suggested_vendor_count: 3,
    last_sourced: null,
    status: 'AWAITING_OUTREACH',
  },
];

export const MOCK_OUTREACH: OutreachEmail[] = [
  {
    outreach_id: 'out-5001',
    vendor_name: 'Apex Talent Solutions',
    requirement_title: 'Principal ML Engineer',
    jobdiva_no: '26-01244',
    sent_at: '2026-06-01 09:14',
    status: 'REPLIED',
    candidates_received: 3,
  },
  {
    outreach_id: 'out-5002',
    vendor_name: 'BlueRiver Staffing',
    requirement_title: 'Principal ML Engineer',
    jobdiva_no: '26-01244',
    sent_at: '2026-06-01 09:14',
    status: 'OPENED',
    candidates_received: 0,
  },
  {
    outreach_id: 'out-5003',
    vendor_name: 'TechBridge Consultants',
    requirement_title: 'Principal ML Engineer',
    jobdiva_no: '26-01244',
    sent_at: '2026-06-01 09:14',
    status: 'DELIVERED',
    candidates_received: 0,
  },
  {
    outreach_id: 'out-5004',
    vendor_name: 'Summit Recruiting Group',
    requirement_title: 'SAP FICO Consultant',
    jobdiva_no: '26-01251',
    sent_at: '2026-05-30 14:02',
    status: 'REPLIED',
    candidates_received: 2,
  },
  {
    outreach_id: 'out-5005',
    vendor_name: 'Vertex Workforce',
    requirement_title: 'SAP FICO Consultant',
    jobdiva_no: '26-01251',
    sent_at: '2026-05-30 14:02',
    status: 'BOUNCED',
    candidates_received: 0,
  },
];

export const MOCK_SUBMISSIONS: VendorSubmission[] = [
  {
    submission_id: 'sub-9001',
    candidate_name: 'Priya Nair',
    vendor_name: 'Apex Talent Solutions',
    requirement_title: 'Principal ML Engineer',
    jobdiva_no: '26-01244',
    submitted_at: '2026-06-02 11:20',
    match_score: 88,
    status: 'IN_REVIEW',
  },
  {
    submission_id: 'sub-9002',
    candidate_name: 'Daniel Okoro',
    vendor_name: 'Apex Talent Solutions',
    requirement_title: 'Principal ML Engineer',
    jobdiva_no: '26-01244',
    submitted_at: '2026-06-02 11:20',
    match_score: 74,
    status: 'NEW',
  },
  {
    submission_id: 'sub-9003',
    candidate_name: 'Mei Chen',
    vendor_name: 'Summit Recruiting Group',
    requirement_title: 'SAP FICO Consultant',
    jobdiva_no: '26-01251',
    submitted_at: '2026-05-31 16:45',
    match_score: 91,
    status: 'PUSHED_TO_JOBDIVA',
  },
  {
    submission_id: 'sub-9004',
    candidate_name: 'Carlos Mendes',
    vendor_name: 'Summit Recruiting Group',
    requirement_title: 'SAP FICO Consultant',
    jobdiva_no: '26-01251',
    submitted_at: '2026-05-31 16:45',
    match_score: 52,
    status: 'REJECTED',
  },
];
