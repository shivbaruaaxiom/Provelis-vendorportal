import { QueryClient } from '@tanstack/react-query';
import { axiomBillKeys } from '@/features/bills/axiom/query-keys';

export async function invalidateAxiomBillList(queryClient: QueryClient) {
  await queryClient.invalidateQueries({ queryKey: axiomBillKeys.list() });
}
