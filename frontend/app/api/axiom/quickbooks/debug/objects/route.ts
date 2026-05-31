import { type NextRequest } from 'next/server';
import { proxyAxiomQuickbooksRequest } from '../../_shared';

export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.toString();
  const suffix = query ? `?${query}` : '';
  return proxyAxiomQuickbooksRequest(`/api/v1/integrations/qb/debug/objects${suffix}`);
}
