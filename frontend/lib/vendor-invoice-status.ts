const VENDOR_INVOICE_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  UNDER_VALIDATION: 'Under Validation',
  VALIDATED: 'Pending Approval',
  EXCEPTION: 'Needs Review',
  CORRECTION_NEEDED: 'Needs Correction',
  APPROVED_AWAITING_CLIENT_PAYMENT: 'Approved Awaiting Client Payment',
  PARTIALLY_PAYABLE: 'Partially Payable',
  PAYABLE: 'Payable',
  SCHEDULED: 'Scheduled',
  SENT_TO_QB: 'Processing',
  QB_CREATED: 'Approved',
  PARTIALLY_PAID: 'Partially Paid',
  PAID: 'Paid',
  CLOSED: 'Closed',
  REJECTED: 'Rejected',
  paid: 'Paid',
  pending: 'Pending',
  unknown: 'Unknown',
};

export function formatVendorInvoiceStatus(status: string) {
  const mappedLabel = VENDOR_INVOICE_STATUS_LABELS[status];
  if (mappedLabel) {
    return mappedLabel;
  }
  return status
    .split('_')
    .map((part) => `${part.charAt(0)}${part.slice(1).toLowerCase()}`)
    .join(' ');
}

export function mapVendorInvoiceStatusTone(status: string) {
  switch (status) {
    case 'PAID':
    case 'CLOSED':
      return 'paid';
    case 'PAYABLE':
    case 'SCHEDULED':
    case 'SENT_TO_QB':
    case 'QB_CREATED':
    case 'APPROVED_AWAITING_CLIENT_PAYMENT':
    case 'PARTIALLY_PAYABLE':
      return 'approved';
    case 'REJECTED':
    case 'CORRECTION_NEEDED':
    case 'EXCEPTION':
      return 'needs-action';
    case 'UNDER_VALIDATION':
    case 'VALIDATED':
    case 'SUBMITTED':
    case 'DRAFT':
    case 'PARTIALLY_PAID':
      return 'in-review';
    case 'paid':
      return 'paid';
    case 'pending':
      return 'pending';
    default:
      return 'unknown';
  }
}

export function formatInvoiceStatusDate(value: string | null) {
  if (!value) {
    return 'N/A';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleDateString();
}

export function formatInvoiceAmount(value: string | number | null) {
  if (value === null || value === undefined) {
    return 'N/A';
  }
  const numeric = typeof value === 'number' ? value : Number(value);
  if (Number.isNaN(numeric)) {
    return String(value);
  }
  return `$${numeric.toLocaleString()}`;
}
