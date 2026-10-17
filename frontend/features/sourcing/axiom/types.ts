export interface VendorProfile {
  vendor_id: string;
  vendor_name: string;
  email: string | null;
  has_email: boolean;
  specializations: string[];
  industries: string[];
  locations: string[];
  description: string | null;
  candidate_count: number;
  updated_at: string | null;
}

export interface VendorProfileListResponse {
  profiles: VendorProfile[];
}

export interface VendorProfileUpdateRequest {
  specializations?: string[];
  industries?: string[];
  locations?: string[];
  description?: string | null;
}

export interface VendorMatchItem {
  vendor_id: string;
  vendor_name: string;
  email: string | null;
  has_email: boolean;
  score: number;
  matched_terms: string[];
  specializations: string[];
  candidate_count: number;
}

export interface VendorMatchRequest {
  requirement_id?: string | null;
  jd_text?: string | null;
}

export interface VendorMatchResponse {
  jd_keywords: string[];
  matches: VendorMatchItem[];
  total_vendors: number;
  source: string;
}

export interface OutreachSendRequest {
  requirement_id?: string | null;
  jd_text?: string | null;
  subject?: string | null;
  message?: string | null;
  vendor_ids: string[];
}

export interface OutreachRecipient {
  vendor_id: string;
  vendor_name: string;
  email: string | null;
  will_send: boolean;
}

export interface OutreachPreviewResponse {
  subject: string;
  text_body: string;
  html_body: string;
  recipients: OutreachRecipient[];
  send_count: number;
  skip_count: number;
}

export interface OutreachSendResultItem {
  vendor_id: string;
  vendor_name: string;
  email: string | null;
  status: 'SENT' | 'SKIPPED' | 'FAILED';
  error: string | null;
}

export interface OutreachSendResponse {
  results: OutreachSendResultItem[];
  sent: number;
  failed: number;
  skipped: number;
}

export type OutreachStatus = 'SENT' | 'FAILED' | 'SKIPPED';

export interface OutreachLogItem {
  outreach_id: string;
  vendor_id: string;
  vendor_name: string;
  requirement_id: string | null;
  job_title: string | null;
  region: string | null;
  recipient_email: string | null;
  subject: string | null;
  status: OutreachStatus;
  error_message: string | null;
  match_score: number | null;
  matched_terms: string[] | null;
  jd_excerpt: string | null;
  sent_at: string | null;
  replied_at: string | null;
  created_at: string | null;
}

export interface InboundPollResponse {
  scanned: number;
  new: number;
  matched_created: number;
  no_token: number;
  no_match: number;
  duplicates: number;
  errors: number;
  notes: string[];
}

export interface OutreachLogResponse {
  items: OutreachLogItem[];
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  vendors_contacted: number;
}

export type SubmissionStatus = 'NEW' | 'IN_REVIEW' | 'PUSHED_TO_JOBDIVA' | 'REJECTED';

export interface SubmissionItem {
  submission_id: string;
  vendor_id: string;
  vendor_name: string;
  requirement_id: string | null;
  job_title: string | null;
  candidate_name: string;
  candidate_email: string | null;
  candidate_phone: string | null;
  current_location: string | null;
  availability: string | null;
  pay_rate: string | null;
  resume_url: string | null;
  resume_file_name: string | null;
  resume_storage_url: string | null;
  source: 'MANUAL' | 'EMAIL';
  notes: string | null;
  status: SubmissionStatus;
  jobdiva_candidate_id: string | null;
  jobdiva_submittal_id: string | null;
  pushed_at: string | null;
  push_error: string | null;
  created_at: string | null;
}

export interface SubmissionListResponse {
  items: SubmissionItem[];
  total: number;
  new_count: number;
  in_review_count: number;
  pushed_count: number;
  rejected_count: number;
}

export interface SubmissionCreateRequest {
  vendor_id: string;
  candidate_name: string;
  requirement_id?: string | null;
  job_title?: string | null;
  candidate_email?: string | null;
  candidate_phone?: string | null;
  current_location?: string | null;
  availability?: string | null;
  pay_rate?: string | null;
  resume_url?: string | null;
  notes?: string | null;
}
