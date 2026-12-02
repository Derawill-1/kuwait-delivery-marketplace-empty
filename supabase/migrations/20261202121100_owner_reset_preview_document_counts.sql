create or replace function public.rabta_admin_test_reset_preview()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_owner uuid;
begin
  select s.user_id into v_owner from public.admin_staff s
  where s.is_active=true and s.role_key='owner' and s.user_id=auth.uid();
  if v_owner is null then raise exception 'Only the active Platform Owner can preview a full environment reset.'; end if;
  return jsonb_build_object(
    'owner_login_preserved',1,
    'other_auth_identities_to_delete',(select count(*) from auth.users where id<>v_owner),
    'rider_private_documents',(select count(*) from storage.objects where bucket_id='rider-private-documents'),
    'vendor_profiles',(select count(*) from public.vendor_profiles),
    'rider_profiles',(select count(*) from public.rider_profiles),
    'delivery_orders',(select count(*) from public.delivery_orders),
    'delivery_batches',(select count(*) from public.delivery_batches),
    'rider_tasks',(select count(*) from public.rider_tasks),
    'vendor_wallets',(select count(*) from public.vendor_wallets),
    'vendor_wallet_transactions',(select count(*) from public.vendor_wallet_transactions),
    'vendor_payments',(select count(*) from public.vendor_payment_records),
    'rider_earnings',(select count(*) from public.rider_earnings),
    'rider_payouts',(select count(*) from public.rider_payouts),
    'api_accounts',(select count(*) from public.vendor_api_accounts),
    'api_credentials',(select count(*) from public.vendor_api_credentials),
    'api_ledger',(select count(*) from public.vendor_api_ledger),
    'api_topups',(select count(*) from public.vendor_api_topup_requests),
    'api_webhooks',(select count(*) from public.vendor_api_webhooks),
    'audit_history',(select count(*) from public.admin_audit_log),
    'automation_history',(select count(*) from public.admin_automation_events),
    'compliance_incidents',(select count(*) from public.admin_incidents),
    'support_cases',(select count(*) from public.admin_support_cases),
    'vendor_status_requests',(select count(*) from public.rabta_vendor_account_status_requests),
    'admin_staff_to_remove',(select count(*) from public.admin_staff where user_id<>v_owner),
    'active_owner_staff_preserved',(select count(*) from public.admin_staff where user_id=v_owner and is_active and role_key='owner')
  );
end;
$$;
revoke all on function public.rabta_admin_test_reset_preview() from public,anon;
grant execute on function public.rabta_admin_test_reset_preview() to authenticated;
