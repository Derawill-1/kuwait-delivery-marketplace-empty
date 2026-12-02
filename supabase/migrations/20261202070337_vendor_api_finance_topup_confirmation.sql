create or replace function public.rabta_api_confirm_topup(
 p_topup_id uuid,p_actor_id uuid,p_note text default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_topup public.vendor_api_topup_requests%rowtype; v_account public.vendor_api_accounts%rowtype;
begin
 if p_actor_id is null then raise exception 'Finance actor is required'; end if;
 select * into v_topup from public.vendor_api_topup_requests where id=p_topup_id for update;
 if not found then raise exception 'Top-up request not found'; end if;
 if v_topup.status<>'pending' then raise exception 'Top-up has already been reviewed'; end if;
 select * into v_account from public.vendor_api_accounts where vendor_user_id=v_topup.vendor_user_id for update;
 if not found then raise exception 'Vendor API account not found'; end if;
 update public.vendor_api_accounts set available_balance=available_balance+v_topup.amount,updated_at=now()
 where vendor_user_id=v_topup.vendor_user_id returning * into v_account;
 update public.vendor_api_topup_requests set status='confirmed',reviewed_at=now(),reviewed_by=p_actor_id,review_note=nullif(trim(coalesce(p_note,'')),'') where id=p_topup_id;
 insert into public.vendor_api_ledger(vendor_user_id,entry_type,amount,balance_effect,available_balance_after,reserved_balance_after,external_reference,description,created_by)
 values(v_topup.vendor_user_id,'top_up',v_topup.amount,'credit',v_account.available_balance,v_account.reserved_balance,'api-topup:'||v_topup.id::text,'Finance-confirmed API balance top-up · '||v_topup.payment_reference,p_actor_id);
 return jsonb_build_object('success',true,'vendor_user_id',v_topup.vendor_user_id,'credited_amount',v_topup.amount,'available_balance',v_account.available_balance);
end; $$;
revoke all on function public.rabta_api_confirm_topup(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.rabta_api_confirm_topup(uuid,uuid,text) to service_role;
