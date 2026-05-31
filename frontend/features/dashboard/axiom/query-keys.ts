export const axiomDashboardKeys = {
  all: ['axiom-dashboard'] as const,
  summary: () => [...axiomDashboardKeys.all, 'summary'] as const,
};
