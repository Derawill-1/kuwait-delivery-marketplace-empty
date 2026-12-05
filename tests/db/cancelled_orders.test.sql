-- Cancelled-orders RPCs: reason + refund listing, note-required resolution, replacement stays unpaid/hidden until
-- payment is confirmed, permission blocking. One transaction ending in an exception: nothing is kept.
do $$
declare
  adm uuid := gen_random_uuid(); sys uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); r1 uuid := gen_random_uuid();
  out text := ''; fails text := ''; ok boolean; res jsonb; oid uuid; nid uuid; rec record; n int; blocked boolean; fee numeric;
  one jsonb := '[{"customer_name":"A","customer_mobile":"+96560000001","delivery_address":"x","delivery_lat":29.35,"delivery_lng":48.0,"schedule_type":"instant"}]';
begin
  insert into auth.users(id,email,aud,role) values (adm,'a@x.test','authenticated','authenticated'),(sys,'s@x.test','authenticated','authenticated'),(u1,'v@x.test','authenticated','authenticated'),(r1,'r@x.test','authenticated','authenticated');
  insert into admin_staff(user_id,role_key,full_name) values (adm,'owner','Owner'),(sys,'system_admin','Sys');
  insert into vendor_profiles(user_id,vendor_number,business_name,location_address,location_lat,location_lng) values (u1,'K1','Cancel One','addr',29.3759,47.9774);
  insert into rider_profiles(user_id,verification_status) values (r1,'approved');
  perform set_config('request.jwt.claim.sub', u1::text, true);
  insert into vendor_wallet_transactions(vendor_user_id,direction,transaction_type,amount,idempotency_key) values (u1,'credit','payment',5.000,'seed-k1');
  res := vendor_submit_order_with_payment(one, '[{"km":4.5,"minutes":9}]', null, 1, null, 'kc-1');
  oid := (res->'orders'->0->>'id')::uuid;
  perform rabta_vendor_cancel_order(oid, 'Customer changed the address');
  perform set_config('request.jwt.claim.sub', adm::text, true);
  select * into rec from rabta_admin_list_cancelled_orders(null) where order_id = oid;
  ok := coalesce(rec.reason = 'Customer changed the address', false) and coalesce(rec.refund_amount,0) > 0 and rec.case_status = 'open' and rec.vendor_name = 'Cancel One';
  out := out || 'D1_reason_refund=' || ok || ';'; if not ok then fails := fails || 'D1 '; end if;
  select count(*) into n from rabta_admin_list_cancelled_orders('Cancel One') where order_id = oid;
  if n <> 1 then fails := fails || 'D1s '; end if;
  blocked := false; begin perform rabta_admin_resolve_cancelled_order(oid, 'resolved', '  '); exception when others then blocked := true; end;
  perform rabta_admin_resolve_cancelled_order(oid, 'reviewing', null);
  perform rabta_admin_resolve_cancelled_order(oid, 'resolved', 'Refund checked, vendor informed');
  ok := blocked and (select status from cancelled_order_cases where order_id = oid) = 'resolved'
        and (select count(*) from admin_audit_log where target_id = oid::text and action = 'cancelled_order.case_updated') = 2;
  out := out || 'D2_note_required=' || coalesce(ok::text,'NULL') || ';'; if not coalesce(ok,false) then fails := fails || 'D2 '; end if;
  res := rabta_admin_create_replacement_order(oid, 'Resend');
  nid := (res->>'order_id')::uuid;
  select rabta_service_fee into fee from delivery_orders where id = nid;
  perform set_config('request.jwt.claim.sub', r1::text, true);
  ok := jsonb_array_length(rider_available_tasks()) = 0;
  begin perform rider_accept_task(nid, null); ok := false; exception when others then null; end;
  if not ok then fails := fails || 'D4a '; end if;
  perform set_config('request.jwt.claim.sub', u1::text, true);
  perform vendor_submit_payment_for_orders(array[nid], fee, 'TX-REPL-1');
  perform set_config('request.jwt.claim.sub', r1::text, true);
  if jsonb_array_length(rider_available_tasks()) <> 0 then fails := fails || 'D4b '; end if;
  update vendor_payment_records set status = 'confirmed' where order_ids @> array[nid];
  ok := jsonb_array_length(rider_available_tasks()) = 1 and (rider_available_tasks()->0->>'order_id')::uuid = nid
        and (select status from delivery_orders where id = oid) = 'cancelled';
  out := out || 'D4_replacement_gated=' || coalesce(ok::text,'NULL') || ';'; if not coalesce(ok,false) then fails := fails || 'D4c '; end if;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  select count(*) into n from rabta_admin_cancelled_order_history(oid);
  if n < 3 then fails := fails || 'D7 '; end if;
  perform set_config('request.jwt.claim.sub', sys::text, true);
  blocked := false; begin perform rabta_admin_cancelled_order_history(oid); exception when others then blocked := true; end;
  if not blocked then fails := fails || 'D7b '; end if;
  blocked := false; begin perform rabta_admin_list_cancelled_orders(null); exception when others then blocked := true; end;
  if not blocked then fails := fails || 'D6a '; end if;
  blocked := false; begin perform rabta_admin_resolve_cancelled_order(oid, 'reviewing', null); exception when others then blocked := true; end;
  if not blocked then fails := fails || 'D6b '; end if;
  blocked := false; begin perform rabta_admin_create_replacement_order(oid, null); exception when others then blocked := true; end;
  if not blocked then fails := fails || 'D6c '; end if;
  raise exception 'RESULT % :: %', case when fails = '' then 'ALL PASS' else 'FAILED[' || fails || ']' end, out;
end $$;
