export interface AxiomBillListItem {
  qb_bill_id: string;
  invoice_id: string | null;
  vendor_invoice_number: string | null;
  vendor_name: string | null;
  doc_number: string | null;
  status: string;
  txn_date: string | null;
  total_amount: string | number | null;
  balance_amount: string | number | null;
  currency_code: string | null;
  line_count: number;
  qb_environment: string | null;
  payment_status: string;
  due_date: string | null;
}

export interface AxiomBillListResponse {
  bills: AxiomBillListItem[];
}
