export const axiomVendorKeys = {
  all: ['axiom-vendors'] as const,
  list: () => [...axiomVendorKeys.all, 'list'] as const,
  detail: (vendorId: string) => [...axiomVendorKeys.all, 'detail', vendorId] as const,
  workers: (vendorId: string) => [...axiomVendorKeys.detail(vendorId), 'workers'] as const,
  compliance: (vendorId: string) =>
    [...axiomVendorKeys.detail(vendorId), 'compliance'] as const,
  complianceDocuments: (vendorId: string) =>
    [...axiomVendorKeys.compliance(vendorId), 'documents'] as const,
  complianceEligibility: (vendorId: string) =>
    [...axiomVendorKeys.compliance(vendorId), 'eligibility'] as const,
};
