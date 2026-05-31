export type ComplianceDocumentStatus =
  | 'MISSING'
  | 'PENDING_REVIEW'
  | 'PENDING_REPLACEMENT_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED';

export type ComplianceDocumentVersionStatus =
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUPERSEDED'
  | 'EXPIRED';

export interface ComplianceDocumentVersion {
  version_id: string;
  version_no: number;
  status: ComplianceDocumentVersionStatus;
  file_name: string;
  content_type: string | null;
  file_size_bytes: number | null;
  submitted_at: string;
  submitted_by_name: string | null;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
  review_note: string | null;
  rejection_reason: string | null;
  expires_at: string | null;
}

export interface ComplianceDocument {
  document_id: string;
  vendor_id: string;
  document_type: string;
  label: string;
  description: string | null;
  is_custom: boolean;
  is_required: boolean;
  status: ComplianceDocumentStatus;
  active_version: ComplianceDocumentVersion | null;
  pending_version: ComplianceDocumentVersion | null;
  versions: ComplianceDocumentVersion[];
}

export interface ComplianceDocumentListResponse {
  vendor_id: string;
  documents: ComplianceDocument[];
}

export interface ComplianceEligibilityBlocker {
  document_id: string;
  document_type: string;
  label: string;
  status: string;
  reason: string;
}

export interface ComplianceEligibilityResponse {
  vendor_id: string;
  can_submit_invoice: boolean;
  approved_required_count: number;
  required_count: number;
  pending_review_count: number;
  blockers: ComplianceEligibilityBlocker[];
}

export interface ComplianceDocumentReviewResponse {
  document: ComplianceDocument;
  eligibility: ComplianceEligibilityResponse;
}

export interface UploadVendorComplianceDocumentInput {
  documentType: string;
  label?: string | null;
  description?: string | null;
  expiresAt?: string | null;
  file: File;
}
