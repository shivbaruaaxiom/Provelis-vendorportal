export const vendorProfileKeys = {
  all: ['axiom-vendor-profiles'] as const,
  list: () => [...vendorProfileKeys.all, 'list'] as const,
};
