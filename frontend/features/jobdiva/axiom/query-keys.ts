export const jobdivaRequirementKeys = {
  all: ['axiom-jobdiva-requirements'] as const,
  list: () => [...jobdivaRequirementKeys.all, 'list'] as const,
  detail: (requirementId: string) =>
    [...jobdivaRequirementKeys.all, 'detail', requirementId] as const,
};

export const jobdivaActivityKeys = {
  all: ['axiom-jobdiva-activities'] as const,
  list: () => [...jobdivaActivityKeys.all, 'list'] as const,
};
