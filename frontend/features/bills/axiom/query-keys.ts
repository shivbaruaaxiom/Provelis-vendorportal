export const axiomBillKeys = {
  all: ['axiom-bills'] as const,
  list: () => [...axiomBillKeys.all, 'list'] as const,
};
