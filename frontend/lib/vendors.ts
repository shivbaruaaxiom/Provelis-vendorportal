export interface AxiomVendorListItem {
  vendor_id: string;
  qb_vendor_id: string | null;
  qb_environment: string | null;
  qb_realm_id: string | null;
  vendor_name: string;
  status: string;
  payout_policy: string | null;
  currency_code: string | null;
  payment_terms_text: string | null;
  qb_display_name: string | null;
  qb_company_name: string | null;
  qb_primary_email: string | null;
  qb_primary_phone: string | null;
  qb_active: boolean | null;
  user_count: number;
  active_user_count: number;
  created_at: string;
  updated_at: string;
}

export interface VendorInviteSummary {
  invite_id: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
  last_sent_at: string;
  status: string;
}

export interface VendorUserSummary {
  user_id: string;
  email: string;
  full_name: string;
  role: string;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
  latest_invite: VendorInviteSummary | null;
}

export interface AxiomVendorTerm {
  vendor_terms_id: string;
  source: string;
  effective_from: string;
  effective_to: string | null;
  billing_frequency: string | null;
  payment_terms_days: number | null;
  payment_terms_text: string | null;
  payment_release_basis: string | null;
  contingent_on_client_payment: boolean | null;
  payout_policy: string | null;
  currency_code: string | null;
  payment_notes: string | null;
  is_default: boolean;
  is_active: boolean;
}

export interface AxiomVendorDetail extends AxiomVendorListItem {
  terms: AxiomVendorTerm[];
  users: VendorUserSummary[];
}

export interface AxiomVendorWorkerSummary {
  worker_id: string;
  external_worker_id: string | null;
  display_name: string;
  default_pay_rate: string | number | null;
  currency_code: string | null;
  qb_item_id: string | null;
  qb_item_name: string | null;
  qb_environment: string | null;
  qb_realm_id: string | null;
}

export interface VendorUserCreateRequest {
  email: string;
  full_name: string;
  role: string;
}

export interface VendorUserUpdateRequest {
  email: string;
  full_name: string;
  role: string;
}

export interface VendorInviteGenerateResponse {
  invite: VendorInviteSummary;
  setup_link: string;
  email_preview: {
    subject: string;
    from_address: string;
    from_name: string;
    support_email: string;
    signature_name: string;
    signature_title: string;
    invoice_cutover_date: string;
  };
}

export function formatVendorDate(timestamp: string) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return timestamp;
  }
  return date.toLocaleDateString();
}

export function formatVendorDateTime(timestamp: string | null) {
  if (!timestamp) {
    return 'Never';
  }
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return timestamp;
  }
  return date.toLocaleString();
}
