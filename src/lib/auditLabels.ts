export const ACTION_LABELS: Record<string, string> = {
  'vendor_order.cancelled': 'Vendor cancelled an order',
  'vendor_order.cancelled_shadow': 'Vendor cancelled an order (charge recorded only)',
  'vendor_order.cancelled_with_charge': 'Vendor cancelled an order with a charge',
  'vendor_wallet.cancellation_charge': 'Cancellation charge applied',
  'payment_account.created': 'Payment account created',
  'vendor_payment.reviewed': 'Vendor payment reviewed',
  'rider_payout_destination.reviewed': 'Rider payout destination reviewed',
  'rider_payout_destination.changed': 'Rider payout destination changed',
  'rider_civil_id_approved': 'Rider Civil ID approved',
  'vendor_account_status_requested': 'Vendor account status change requested',
  'vendor_account_status_approved_and_applied': 'Vendor account status change approved',
  'vendor_account_status_request_rejected': 'Vendor account status request rejected',
  'vendor_contact_verification_updated': 'Vendor contact verification updated',
  'payout_policy_change_requested': 'Payout policy change requested',
  'payout_policy_change_approved_and_applied': 'Payout policy change approved',
  'payout_policy_change_rejected': 'Payout policy change rejected',
  'pricing_parameter_changed': 'Pricing setting changed',
};
export const TARGET_LABELS: Record<string, string> = {
  vendor_payment: 'Vendor payment', payment_account: 'Payment account', vendor_profiles: 'Vendor profile',
  vendor: 'Vendor', rider: 'Rider', order: 'Order', rabta_payout_policy_requests: 'Payout policy request',
  payout_policy_requests: 'Payout policy request', rabta_pricing_params: 'Pricing setting',
};
