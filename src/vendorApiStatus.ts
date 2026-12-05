// Vendor API account lifecycle. Mirrored in the database function rabta_vendor_api_set_status (supabase/migrations/20261205200000_vendor_api_atomic_status.sql), which is authoritative.
export type ApiStatus = 'pending' | 'active' | 'suspended' | 'revoked';
export type ApiAction = 'approve' | 'suspend' | 'reactivate' | 'revoke';

export const API_TRANSITIONS: Record<ApiStatus, Partial<Record<ApiAction, ApiStatus>>> = {
  pending: { approve: 'active', revoke: 'revoked' },
  active: { suspend: 'suspended', revoke: 'revoked' },
  suspended: { reactivate: 'active', revoke: 'revoked' },
  revoked: {}, // permanent: a revoked integration can never be approved or restored
};

export const apiActionsFor = (status: string): ApiAction[] =>
  Object.keys(API_TRANSITIONS[(status as ApiStatus)] ?? {}) as ApiAction[];

export const canTransition = (from: string, to: string): boolean =>
  Object.values(API_TRANSITIONS[(from as ApiStatus)] ?? {}).includes(to as ApiStatus);
