import { apiClient } from '@/lib/api/http-client';
import { type DashboardResponse } from '@/features/dashboard/axiom/types';

export function getAxiomDashboard() {
  return apiClient.get<DashboardResponse>(
    '/api/axiom/dashboard',
    undefined,
    'Failed to load dashboard.'
  );
}
