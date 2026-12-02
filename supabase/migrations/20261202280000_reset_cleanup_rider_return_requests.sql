-- Include general rider return requests in the owner reset preview and cleanup.
CREATE OR REPLACE FUNCTION public.rabta_admin_reset_test_accounts(p_confirmation text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_owner uuid := auth.uid();
  v_counts jsonb;
  v_admin_staff_removed integer := 0;
begin
  if not exists (select 1 from public.admin_staff s where s.user_id=v_owner and s.is_active=true and s.role_key='owner') then
    raise exception 'Only an active Platform Owner can reset the RABTA test environment.';
  end if;
  if p_confirmation is distinct from 'RESET RABTA TEST ENVIRONMENT' then raise exception 'Confirmation phrase does not match.'; end if;
  perform pg_advisory_xact_lock(hashtext('rabta_full_environment_reset'));
  v_counts := jsonb_build_object(
    'vendor_profiles',(select count(*) from public.vendor_profiles),'rider_profiles',(select count(*) from public.rider_profiles),
    'orders',(select count(*) from public.delivery_orders),'delivery_batches',(select count(*) from public.delivery_batches),
    'rider_tasks',(select count(*) from public.rider_tasks),'wallets',(select count(*) from public.vendor_wallets),
    'wallet_transactions',(select count(*) from public.vendor_wallet_transactions),'vendor_payments',(select count(*) from public.vendor_payment_records),
    'rider_earnings',(select count(*) from public.rider_earnings),'rider_payouts',(select count(*) from public.rider_payouts),
    'api_accounts',(select count(*) from public.vendor_api_accounts),'api_credentials',(select count(*) from public.vendor_api_credentials),
    'api_ledger',(select count(*) from public.vendor_api_ledger),'api_topups',(select count(*) from public.vendor_api_topup_requests),
    'api_webhooks',(select count(*) from public.vendor_api_webhooks),'audit_history',(select count(*) from public.admin_audit_log),
    'automation_history',(select count(*) from public.admin_automation_events),'compliance_incidents',(select count(*) from public.admin_incidents),
    'support_cases',(select count(*) from public.admin_support_cases),'vendor_status_requests',(select count(*) from public.rabta_vendor_account_status_requests),
    'notifications',(select count(*) from public.notifications)
  );
  delete from public.notifications;
  delete from public.rider_location_pings;
  delete from public.rider_contact_attempts;
  delete from public.rider_reassignment_requests;
  delete from public.rider_task_events;
  delete from public.rider_location_exception_requests;
  delete from public.rider_return_requests;
  delete from public.rider_delivery_change_requests;
  delete from public.rider_task_orders;
  delete from public.vendor_api_event_outbox;
  delete from public.vendor_api_idempotency;
  delete from public.vendor_api_ledger;
  delete from public.vendor_api_topup_requests;
  delete from public.vendor_api_credentials;
  delete from public.vendor_api_webhooks;
  delete from public.vendor_api_accounts;
  delete from public.vendor_cancellation_credit_cases;
  delete from public.vendor_outstanding_charges;
  delete from public.rider_payout_allocations;
  delete from public.rider_payout_requests;
  delete from public.rider_payout_batch_items;
  delete from public.rider_earnings;
  delete from public.rider_payouts;
  delete from public.rider_payout_batches;
  delete from public.rider_payout_destinations;
  execute 'alter table public.vendor_wallet_transactions disable trigger vendor_wallet_ledger_immutable';
  delete from public.vendor_wallet_transactions;
  execute 'alter table public.vendor_wallet_transactions enable trigger vendor_wallet_ledger_immutable';
  delete from public.vendor_payment_records;
  delete from public.vendor_wallets;
  delete from public.vendor_order_counters;
  delete from public.admin_support_cases;
  delete from public.admin_incidents;
  delete from public.delivery_orders;
  delete from public.rider_tasks;
  delete from public.delivery_batches;
  delete from public.rider_profiles;
  delete from public.vendor_profiles;
  delete from public.admin_automation_events;
  delete from public.rabta_admin_delegations;
  delete from public.rabta_vendor_account_status_requests;
  delete from public.rabta_payout_policy_requests;
  delete from public.rabta_pricing_history;
  update public.rider_help_articles set created_by=case when created_by is distinct from v_owner then null else created_by end,updated_by=case when updated_by is distinct from v_owner then null else updated_by end;
  update public.platform_settings set updated_by=v_owner where updated_by is distinct from v_owner;
  update public.platform_payment_accounts set updated_by=v_owner where updated_by is distinct from v_owner;
  update public.rider_payout_settings set updated_by=v_owner where updated_by is distinct from v_owner;
  update public.admin_staff set created_by=v_owner where created_by is distinct from v_owner;
  delete from public.admin_staff where user_id <> v_owner;
  get diagnostics v_admin_staff_removed = row_count;
  delete from public.profiles where id <> v_owner;
  update public.rabta_payout_scheduler_state set last_run_at=null,last_batch_id=null,last_result='{}'::jsonb,updated_at=now();
  -- Preserve the complete audit trail until each test-only entry can be safely classified.
  v_counts := v_counts || jsonb_build_object('audit_history',0,'audit_history_preserved',(select count(*) from public.admin_audit_log));
  return jsonb_build_object(
    'success',true,'financial_and_operational_records_removed',v_counts,
    'other_auth_identities_require_admin_api_deletion',true,'admin_staff_removed',v_admin_staff_removed,
    'owner_login_preserved',true,'owner_role_preserved',true,'admin_roles_preserved',true,
    'platform_settings_preserved',true,'payment_accounts_preserved',true,
    'pricing_and_payout_configuration_preserved',true,'audit_history_cleared',false,'audit_history_preserved',true,'audit_history_preserved_count',(select count(*) from public.admin_audit_log)
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.rabta_admin_test_reset_preview()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'rider_delivery_change_requests',(select count(*) from public.rider_delivery_change_requests),
    'rider_location_exceptions',(select count(*) from public.rider_location_exception_requests),
    'rider_return_requests',(select count(*) from public.rider_return_requests),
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
    'audit_history',0,
    'audit_history_preserved',(select count(*) from public.admin_audit_log),
    'automation_history',(select count(*) from public.admin_automation_events),
    'compliance_incidents',(select count(*) from public.admin_incidents),
    'support_cases',(select count(*) from public.admin_support_cases),
    'vendor_status_requests',(select count(*) from public.rabta_vendor_account_status_requests),
    'admin_staff_to_remove',(select count(*) from public.admin_staff where user_id<>v_owner),
    'active_owner_staff_preserved',(select count(*) from public.admin_staff where user_id=v_owner and is_active and role_key='owner')
  );
end;
$function$
;
