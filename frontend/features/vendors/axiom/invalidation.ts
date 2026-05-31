import { QueryClient } from '@tanstack/react-query';
import { axiomVendorKeys } from '@/features/vendors/axiom/query-keys';
import {
  type AxiomVendorDetail,
  type VendorUserSummary,
} from '@/features/vendors/axiom/types';

function syncVendorCountsFromUsers(vendor: AxiomVendorDetail): AxiomVendorDetail {
  return {
    ...vendor,
    user_count: vendor.users.length,
    active_user_count: vendor.users.filter((user) => user.is_active).length,
  };
}

export function upsertVendorUserInDetail(
  queryClient: QueryClient,
  vendorId: string,
  user: VendorUserSummary
) {
  queryClient.setQueryData<AxiomVendorDetail | undefined>(
    axiomVendorKeys.detail(vendorId),
    (current) => {
      if (!current) return current;

      const existingIndex = current.users.findIndex((item) => item.user_id === user.user_id);
      const users =
        existingIndex === -1
          ? [...current.users, user]
          : current.users.map((item) => (item.user_id === user.user_id ? user : item));

      return syncVendorCountsFromUsers({ ...current, users });
    }
  );
}

export function deactivateVendorUserInDetail(
  queryClient: QueryClient,
  vendorId: string,
  userId: string
) {
  queryClient.setQueryData<AxiomVendorDetail | undefined>(
    axiomVendorKeys.detail(vendorId),
    (current) => {
      if (!current) return current;

      const users = current.users.map((user) =>
        user.user_id === userId ? { ...user, is_active: false } : user
      );

      return syncVendorCountsFromUsers({ ...current, users });
    }
  );
}

export async function invalidateAxiomVendorList(queryClient: QueryClient) {
  await queryClient.invalidateQueries({ queryKey: axiomVendorKeys.list() });
}

export async function invalidateAxiomVendorDetail(
  queryClient: QueryClient,
  vendorId: string
) {
  await queryClient.invalidateQueries({ queryKey: axiomVendorKeys.detail(vendorId) });
}

export async function invalidateAxiomVendorCompliance(
  queryClient: QueryClient,
  vendorId: string
) {
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: axiomVendorKeys.complianceDocuments(vendorId),
    }),
    queryClient.invalidateQueries({
      queryKey: axiomVendorKeys.complianceEligibility(vendorId),
    }),
  ]);
}
