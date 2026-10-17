import { apiClient } from '@/lib/api/http-client';
import {
  type OutreachPreviewResponse,
  type OutreachSendRequest,
  type OutreachSendResponse,
  type VendorMatchRequest,
  type VendorMatchResponse,
} from '@/features/sourcing/axiom/types';

export function matchVendors(payload: VendorMatchRequest) {
  return apiClient.post<VendorMatchResponse>(
    '/api/axiom/sourcing/match-vendors',
    JSON.stringify(payload),
    undefined,
    'Failed to match vendors.'
  );
}

export function previewVendorOutreach(payload: OutreachSendRequest) {
  return apiClient.post<OutreachPreviewResponse>(
    '/api/axiom/sourcing/outreach/preview',
    JSON.stringify(payload),
    undefined,
    'Failed to build email preview.'
  );
}

export function sendVendorOutreach(payload: OutreachSendRequest) {
  return apiClient.post<OutreachSendResponse>(
    '/api/axiom/sourcing/outreach/send',
    JSON.stringify(payload),
    undefined,
    'Failed to send vendor outreach.'
  );
}
