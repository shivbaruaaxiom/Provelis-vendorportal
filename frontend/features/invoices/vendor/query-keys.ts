export const vendorInvoiceKeys = {
  all: ['vendor-invoices'] as const,
  list: () => [...vendorInvoiceKeys.all, 'list'] as const,
  detail: (invoiceId: string) => [...vendorInvoiceKeys.all, 'detail', invoiceId] as const,
  attachments: (invoiceId: string) =>
    [...vendorInvoiceKeys.all, 'detail', invoiceId, 'attachments'] as const,
  builder: () => [...vendorInvoiceKeys.all, 'builder'] as const,
  billingPeriods: (workerId: string) =>
    [...vendorInvoiceKeys.builder(), 'billing-periods', workerId] as const,
  billingWeeks: (workerId: string, periodLabel: string) =>
    [...vendorInvoiceKeys.builder(), 'billing-weeks', workerId, periodLabel] as const,
};
