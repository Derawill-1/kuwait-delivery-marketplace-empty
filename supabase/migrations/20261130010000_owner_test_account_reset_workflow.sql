-- Owner-only reset workflow for vendor/rider test profiles and linked records.
-- Applied to Supabase project rabta-dev.
create or replace function public.rabta_admin_test_reset_preview()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_vendor_ids uuid[]; v_rider_ids uuid[]; v_order_ids uuid[]; v_task_ids uuid[]; v_result jsonb;
begin
 if not exists(select 1 from public.admin_staff s where s.user_id=auth.uid() and s.is_active=true and s.role_key='owner') then raise exception 'Only an active RABTA owner can preview a test-data reset.'; end if;
 select coalesce(array_agg(user_id),array[]::uuid[]) into v_vendor_ids from public.vendor_profiles;
 select coalesce(array_agg(user_id),array[]::uuid[]) into v_rider_ids from public.rider_profiles;
 select coalesce(array_agg(id),array[]::uuid[]) into v_task_ids from public.rider_tasks where rider_user_id=any(v_rider_ids);
 select coalesce(array_agg(id),array[]::uuid[]) into v_order_ids from public.delivery_orders where vendor_user_id=any(v_vendor_ids) or rider_task_id=any(v_task_ids) or id in(select order_id from public.rider_task_orders where task_id=any(v_task_ids));
 select jsonb_build_object('vendors',cardinality(v_vendor_ids),'riders',cardinality(v_rider_ids),'orders',cardinality(v_order_ids),'tasks',cardinality(v_task_ids),'delivered_orders',(select count(*) from public.delivery_orders where id=any(v_order_ids) and status='delivered'),'earnings',(select count(*) from public.rider_earnings where rider_user_id=any(v_rider_ids) or order_id=any(v_order_ids)),'vendor_wallet_transactions',(select count(*) from public.vendor_wallet_transactions where vendor_user_id=any(v_vendor_ids) or order_id=any(v_order_ids)),'vendor_payments',(select count(*) from public.vendor_payment_records where vendor_user_id=any(v_vendor_ids)),'notifications',(select count(*) from public.notifications where user_id=any(v_vendor_ids||v_rider_ids) or order_id=any(v_order_ids)),'admin_accounts_preserved',(select count(*) from public.admin_staff where is_active=true)) into v_result;
 return v_result;
end; $$;
create or replace function public.rabta_admin_reset_test_accounts(p_confirmation text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_vendor_ids uuid[]; v_rider_ids uuid[]; v_order_ids uuid[]; v_task_ids uuid[]; v_batch_ids uuid[];
begin
 if not exists(select 1 from public.admin_staff s where s.user_id=auth.uid() and s.is_active=true and s.role_key='owner') then raise exception 'Only an active RABTA owner can reset test accounts.'; end if;
 if p_confirmation is distinct from 'RESET VENDOR AND RIDER TEST DATA' then raise exception 'Confirmation phrase does not match.'; end if;
 perform pg_advisory_xact_lock(hashtext('rabta_test_account_reset'));
 select coalesce(array_agg(user_id),array[]::uuid[]) into v_vendor_ids from public.vendor_profiles;
 select coalesce(array_agg(user_id),array[]::uuid[]) into v_rider_ids from public.rider_profiles;
 select coalesce(array_agg(id),array[]::uuid[]) into v_task_ids from public.rider_tasks where rider_user_id=any(v_rider_ids);
 select coalesce(array_agg(id),array[]::uuid[]) into v_order_ids from public.delivery_orders where vendor_user_id=any(v_vendor_ids) or rider_task_id=any(v_task_ids) or id in(select order_id from public.rider_task_orders where task_id=any(v_task_ids));
 select coalesce(array_agg(id),array[]::uuid[]) into v_batch_ids from public.delivery_batches where id in(select batch_id from public.delivery_orders where id=any(v_order_ids)) or id in(select batch_id from public.rider_tasks where id=any(v_task_ids));
 delete from public.notifications where user_id=any(v_vendor_ids||v_rider_ids) or order_id=any(v_order_ids);
 delete from public.rider_location_pings where rider_user_id=any(v_rider_ids) or task_id=any(v_task_ids);
 delete from public.rider_contact_attempts where rider_user_id=any(v_rider_ids) or order_id=any(v_order_ids) or task_id=any(v_task_ids);
 delete from public.rider_reassignment_requests where task_id=any(v_task_ids);
 delete from public.rider_payout_allocations where earning_id in(select id from public.rider_earnings where rider_user_id=any(v_rider_ids) or order_id=any(v_order_ids)) or payout_id in(select id from public.rider_payouts where rider_user_id=any(v_rider_ids));
 delete from public.rider_payout_requests where rider_user_id=any(v_rider_ids);
 delete from public.rider_payout_batch_items where payout_id in(select id from public.rider_payouts where rider_user_id=any(v_rider_ids));
 delete from public.rider_payouts where rider_user_id=any(v_rider_ids);
 delete from public.rider_payout_destinations where rider_user_id=any(v_rider_ids);
 delete from public.rider_earnings where rider_user_id=any(v_rider_ids) or order_id=any(v_order_ids);
 delete from public.vendor_cancellation_credit_cases where vendor_user_id=any(v_vendor_ids) or order_id=any(v_order_ids);
 delete from public.vendor_outstanding_charges where vendor_user_id=any(v_vendor_ids) or order_id=any(v_order_ids);
 delete from public.vendor_wallet_transactions where vendor_user_id=any(v_vendor_ids) or order_id=any(v_order_ids);
 delete from public.vendor_payment_records where vendor_user_id=any(v_vendor_ids);
 delete from public.vendor_wallets where vendor_user_id=any(v_vendor_ids);
 delete from public.vendor_order_counters where vendor_user_id=any(v_vendor_ids);
 update public.delivery_orders set rider_task_id=null,batch_id=null where id=any(v_order_ids);
 delete from public.rider_task_orders where task_id=any(v_task_ids) or order_id=any(v_order_ids);
 delete from public.delivery_orders where id=any(v_order_ids);
 delete from public.rider_tasks where id=any(v_task_ids);
 delete from public.delivery_batches where id=any(v_batch_ids);
 delete from public.rider_profiles where user_id=any(v_rider_ids);
 delete from public.vendor_profiles where user_id=any(v_vendor_ids);
 insert into public.admin_audit_log(actor_id,action,target_type,target_id,details) values(auth.uid(),'test_accounts_reset','vendor_rider_test_data','all',jsonb_build_object('vendor_accounts_removed',cardinality(v_vendor_ids),'rider_accounts_removed',cardinality(v_rider_ids),'orders_removed_including_delivered',cardinality(v_order_ids),'tasks_removed',cardinality(v_task_ids),'warning','Auth identities and all administrator records/roles were preserved.'));
 return jsonb_build_object('vendors_removed',cardinality(v_vendor_ids),'riders_removed',cardinality(v_rider_ids),'orders_removed_including_delivered',cardinality(v_order_ids),'tasks_removed',cardinality(v_task_ids),'auth_users_deleted',0,'admin_accounts_preserved',true,'audit_recorded',true);
end; $$;
revoke all on function public.rabta_admin_test_reset_preview() from public;
revoke all on function public.rabta_admin_reset_test_accounts(text) from public;
grant execute on function public.rabta_admin_test_reset_preview() to authenticated;
grant execute on function public.rabta_admin_reset_test_accounts(text) to authenticated;
