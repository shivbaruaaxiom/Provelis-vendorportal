export type SurveyQuestionType =
  | 'tags'
  | 'select'
  | 'multiselect'
  | 'number'
  | 'textarea';

export interface SurveyQuestion {
  id: string;
  label: string;
  type: SurveyQuestionType;
  options?: string[] | null;
  required?: boolean;
  placeholder?: string | null;
  help_text?: string | null;
}

export interface SurveyRecipient {
  vendor_id: string;
  vendor_name: string;
  email: string | null;
  status: string;
  error_message?: string | null;
  sent_at: string | null;
  opened_at: string | null;
  responded_at: string | null;
  answers?: Record<string, unknown> | null;
}

export interface SurveyStatus {
  questions: SurveyQuestion[];
  recipients: SurveyRecipient[];
  active_vendor_count: number;
  sent: number;
  failed: number;
  opened: number;
  responded: number;
}

export interface SurveySendResult {
  total: number;
  sent: number;
  failed: number;
  skipped: number;
}

export interface SurveyRecipientPreview {
  vendor_id: string;
  vendor_name: string;
  email: string | null;
  will_send: boolean;
}

export interface SurveyPreview {
  subject: string;
  text_body: string;
  html_body: string;
  questions: SurveyQuestion[];
  recipients: SurveyRecipientPreview[];
  total: number;
  send_count: number;
  skip_count: number;
}
