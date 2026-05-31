export type {
  AxiomVendorDetail,
  AxiomVendorListItem,
  AxiomVendorWorkerSummary,
  AxiomVendorTerm,
  VendorInviteGenerateResponse,
  VendorInviteSummary,
  VendorUserCreateRequest,
  VendorUserSummary,
  VendorUserUpdateRequest,
} from '@/lib/vendors';

export type ComplianceDocumentStatus =
  | 'APPROVED'
  | 'PENDING_REVIEW'
  | 'PENDING_REPLACEMENT_REVIEW'
  | 'MISSING'
  | 'EXPIRED'
  | 'REJECTED';

export type ComplianceVersionStatus =
  | 'APPROVED'
  | 'PENDING_REVIEW'
  | 'REJECTED'
  | 'SUPERSEDED'
  | 'EXPIRED';

export interface ComplianceVersion {
  version_id: string;
  version_no: number;
  status: ComplianceVersionStatus;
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
  active_version: ComplianceVersion | null;
  pending_version: ComplianceVersion | null;
  versions: ComplianceVersion[];
}

export interface ComplianceListResponse {
  vendor_id: string;
  documents: ComplianceDocument[];
}

export interface ComplianceEligibilityResponse {
  vendor_id: string;
  can_submit_invoice: boolean;
  approved_required_count: number;
  required_count: number;
  pending_review_count: number;
  blockers: Array<{
    document_id: string;
    document_type: string;
    label: string;
    status: string;
    reason: string;
  }>;
}

export interface ReviewActionResponse {
  eligibility?: ComplianceEligibilityResponse;
}
