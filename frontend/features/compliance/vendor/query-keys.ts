export const vendorComplianceKeys = {
  all: ['vendor-compliance'] as const,
  documents: () => [...vendorComplianceKeys.all, 'documents'] as const,
  eligibility: () => [...vendorComplianceKeys.all, 'eligibility'] as const,
};
