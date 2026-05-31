export interface DashboardVendorMetrics {
  total: number;
  active: number;
  inactive: number;
  created_last_30d: number;
  active_users: number;
}

export interface DashboardInvoiceStatusBucket {
  status: string;
  count: number;
  total_amount: string;
}

export interface DashboardTrendPoint {
  date: string;
  count: number;
}

export interface DashboardInvoiceMetrics {
  by_status: DashboardInvoiceStatusBucket[];
  pending_axiom_review: number;
  needs_vendor_action: number;
  payable: number;
  paid_this_month: number;
  submitted_this_month: number;
  total_payable_amount: string;
  total_paid_this_month: string;
  submission_trend: DashboardTrendPoint[];
}

export interface DashboardCategoryBucket {
  key: string;
  count: number;
}

export interface DashboardTicketMetrics {
  open: number;
  waiting_on_axiom: number;
  waiting_on_vendor: number;
  resolved_last_7d: number;
  urgent_open: number;
  by_category: DashboardCategoryBucket[];
  by_priority: DashboardCategoryBucket[];
  creation_trend: DashboardTrendPoint[];
}

export interface DashboardComplianceMetrics {
  pending_review: number;
  approved: number;
  rejected: number;
  missing_required: number;
  expired: number;
  expiring_in_30d: number;
}

export interface DashboardQbEntityState {
  entity_name: string;
  environment: string | null;
  last_status: string;
  last_successful_sync_at: string | null;
  last_started_at: string | null;
  last_error: string | null;
}

export interface DashboardQbConnection {
  realm_id: string;
  environment: string;
  is_active: boolean;
  connected_at: string;
}

export interface DashboardQuickbooksMetrics {
  connections: DashboardQbConnection[];
  entity_states: DashboardQbEntityState[];
  running_count: number;
  failed_last_24h: number;
}

export interface DashboardActivityItem {
  type: string;
  label: string;
  vendor_name: string | null;
  at: string;
  href: string | null;
}

export interface DashboardResponse {
  generated_at: string;
  vendors: DashboardVendorMetrics;
  invoices: DashboardInvoiceMetrics;
  tickets: DashboardTicketMetrics;
  compliance: DashboardComplianceMetrics;
  quickbooks: DashboardQuickbooksMetrics;
  recent_activity: DashboardActivityItem[];
}
