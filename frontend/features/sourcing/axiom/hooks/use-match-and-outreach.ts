'use client';

import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  matchVendors,
  previewVendorOutreach,
  sendVendorOutreach,
} from '@/features/sourcing/axiom/api/match-and-outreach';
import {
  type OutreachSendRequest,
  type OutreachSendResponse,
  type VendorMatchRequest,
} from '@/features/sourcing/axiom/types';

export function useMatchVendors() {
  return useMutation({
    mutationFn: (payload: VendorMatchRequest) => matchVendors(payload),
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Failed to match vendors.');
    },
  });
}

export function usePreviewVendorOutreach() {
  return useMutation({
    mutationFn: (payload: OutreachSendRequest) => previewVendorOutreach(payload),
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Failed to build preview.');
    },
  });
}

export function useSendVendorOutreach() {
  return useMutation({
    mutationFn: (payload: OutreachSendRequest) => sendVendorOutreach(payload),
    onSuccess: (data: OutreachSendResponse) => {
      const parts = [`${data.sent} sent`];
      if (data.skipped) parts.push(`${data.skipped} skipped (no email)`);
      if (data.failed) parts.push(`${data.failed} failed`);
      if (data.failed) toast.error(`Outreach: ${parts.join(' · ')}`);
      else toast.success(`Outreach sent — ${parts.join(' · ')}.`);
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Failed to send outreach.');
    },
  });
}
