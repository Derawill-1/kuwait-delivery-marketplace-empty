alter table public.vendor_api_accounts drop constraint if exists vendor_api_accounts_billing_mode_check;
alter table public.vendor_api_accounts add constraint vendor_api_accounts_billing_mode_check
  check (billing_mode in ('checkout_based_pending','checkout_based'));
alter table public.vendor_api_accounts alter column billing_mode set default 'checkout_based_pending';
update public.vendor_api_accounts set billing_mode='checkout_based_pending';
