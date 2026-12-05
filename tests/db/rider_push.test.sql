-- Rider push notifications: token registration, enqueue-on-dispatchable (payment confirmed only), eligibility,
-- duplicate prevention, invalid-token handling, privileges. Run AFTER the migration (or inside a rolled-back
-- transaction together with it). Ends in an exception: nothing is kept.
do $$
declare
  adm uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); r3 uuid := gen_random_uuid();
  out text := ''; fails text := ''; ok boolean; res jsonb; o1 uuid; o2 uuid; o3 uuid; fee numeric; n int; blocked boolean; rec record;
  d1 uuid; d2 uuid; d3 uuid; ob uuid;
  tokA text := 'ExponentPushToken[AAAAAAAAAAAAAAAAAAAAAA]'; tokB text := 'ExponentPushToken[BBBBBBBBBBBBBBBBBBBBBB]'; tokC text := 'ExponentPushToken[CCCCCCCCCCCCCCCCCCCCCC]';
  one jsonb := '[{"customer_name":"A","customer_mobile":"+96560000001","delivery_address":"x","delivery_lat":29.35,"delivery_lng":48.0,"schedule_type":"instant"}]';
begin
  insert into auth.users(id,email,aud,role) values (adm,'a@x.test','authenticated','authenticated'),(u1,'v@x.test','authenticated','authenticated'),
    (r1,'r1@x.test','authenticated','authenticated'),(r2,'r2@x.test','authenticated','authenticated'),(r3,'r3@x.test','authenticated','authenticated');
  insert into admin_staff(user_id,role_key,full_name) values (adm,'owner','Owner');
  insert into vendor_profiles(user_id,vendor_number,business_name,location_address,location_lat,location_lng) values (u1,'P1','Push One','addr',29.3759,47.9774);
  insert into rider_profiles(user_id,verification_status) values (r1,'approved'),(r2,'approved'),(r3,'submitted');

  -- P1 registration
  perform set_config('request.jwt.claim.sub', r1::text, true);
  perform rider_register_push_token(tokA, 'android', 'Pixel');
  blocked := false; begin perform rider_register_push_token('not-a-token', 'android'); exception when others then blocked := true; end;
  ok := blocked; blocked := false;
  perform set_config('request.jwt.claim.sub', u1::text, true);
  begin perform rider_register_push_token(tokB, 'android'); exception when others then blocked := true; end;  -- vendor is not a rider
  ok := ok and blocked and (select count(*) from rider_push_devices where user_id = r1 and enabled) = 1;
  perform set_config('request.jwt.claim.sub', r2::text, true);
  perform rider_register_push_token(tokB, 'android'); perform rider_register_push_token(tokC, 'ios');
  perform set_config('request.jwt.claim.sub', r3::text, true);
  perform rider_register_push_token('ExponentPushToken[DDDDDDDDDDDDDDDDDDDDDD]', 'android');  -- unapproved rider
  perform set_config('request.jwt.claim.sub', r2::text, true);
  perform rider_register_push_token(tokA, 'android'); -- token moves to the current account (shared phone)
  ok := ok and (select user_id from rider_push_devices where expo_push_token = tokA) = r2;
  perform set_config('request.jwt.claim.sub', r1::text, true);
  perform rider_register_push_token(tokA, 'android'); -- and back
  out := out || 'P1_register=' || coalesce(ok::text,'NULL') || ';'; if not coalesce(ok,false) then fails := fails || 'P1 '; end if;

  -- P2 an unpaid / awaiting-verification order does NOT enqueue; confirmation does, exactly once
  perform set_config('request.jwt.claim.sub', u1::text, true);
  res := vendor_submit_order_with_payment(one, '[{"km":4.5,"minutes":9}]', null, 1, 'TX-PUSH-1', 'push-1');
  o1 := (res->'orders'->0->>'id')::uuid;
  select count(*) into n from rider_push_outbox where order_id = o1;
  ok := n = 0; out := out || 'P2a_unpaid_no_push=' || ok || ';'; if not ok then fails := fails || 'P2a '; end if;
  update vendor_payment_records set status = 'confirmed' where order_ids @> array[o1];
  update delivery_orders set customer_name = 'B' where id = o1;
  select count(*) into n from rider_push_outbox where order_id = o1;
  ok := n = 1; out := out || 'P2b_confirmed_one_push=' || ok || ';'; if not ok then fails := fails || 'P2b(' || n || ') '; end if;

  -- P3 eligibility: approved + no active task + enabled device only
  perform set_config('request.jwt.claim.role', 'service_role', true);
  create temp table claimed on commit drop as select * from rider_push_claim(10);
  select count(device_id) into n from claimed;
  ok := n = 3 and not exists (select 1 from claimed c join rider_push_devices d on d.id = c.device_id where d.user_id = r3);
  out := out || 'P3_eligible_devices=' || n || ';'; if not coalesce(ok,false) then fails := fails || 'P3 '; end if;
  ob := (select outbox_id from claimed where device_id is not null limit 1);

  -- P4 record: one in-app history row per rider even with two devices; duplicates are not re-claimed
  for rec in select * from claimed where device_id is not null loop
    perform rider_push_record(rec.outbox_id, rec.device_id, 'ticket-' || rec.device_id, 'sent', null);
  end loop;
  select count(*) into n from notifications where kind = 'new_delivery' and data->>'outbox_id' = ob::text;
  ok := n = 2; -- r1 (1 device) and r2 (2 devices) => 2 riders
  out := out || 'P4_history_rows=' || n || ';'; if not ok then fails := fails || 'P4 '; end if;
  perform rider_push_finish(ob, 'done', null);
  select count(device_id) into n from rider_push_claim(10);
  ok := n = 0; out := out || 'P5_no_duplicates=' || ok || ';'; if not ok then fails := fails || 'P5 '; end if;

  -- P6 invalid token disables the device; repeated errors disable after 5
  select id into d1 from rider_push_devices where expo_push_token = tokC;
  perform rider_push_record(ob, d1, null, 'invalid_token', 'DeviceNotRegistered');
  select id into d2 from rider_push_devices where expo_push_token = tokB;
  for n in 1..5 loop perform rider_push_record(ob, d2, null, 'error', 'MessageRateExceeded'); end loop;
  ok := not (select enabled from rider_push_devices where id = d1) and not (select enabled from rider_push_devices where id = d2);
  out := out || 'P6_invalid_disabled=' || coalesce(ok::text,'NULL') || ';'; if not coalesce(ok,false) then fails := fails || 'P6 '; end if;

  -- P7 a busy rider (active task) is not notified for the next order
  perform set_config('request.jwt.claim.sub', r2::text, true);
  perform rider_register_push_token('ExponentPushToken[EEEEEEEEEEEEEEEEEEEEEE]', 'android');
  perform set_config('request.jwt.claim.sub', u1::text, true);
  insert into vendor_wallet_transactions(vendor_user_id,direction,transaction_type,amount,idempotency_key) values (u1,'credit','payment',50.000,'seed-push');
  res := vendor_submit_order_with_payment(one, '[{"km":3,"minutes":6}]', null, 1, null, 'push-2');
  o2 := (res->'orders'->0->>'id')::uuid;
  perform set_config('request.jwt.claim.sub', r1::text, true);
  perform rider_accept_task(o2, null);
  perform set_config('request.jwt.claim.sub', u1::text, true);
  res := vendor_submit_order_with_payment(one, '[{"km":2,"minutes":5}]', null, 1, null, 'push-3');
  o3 := (res->'orders'->0->>'id')::uuid;
  drop table claimed; create temp table claimed2 on commit drop as select * from rider_push_claim(10);
  ok := exists (select 1 from claimed2 c join rider_push_devices d on d.id = c.device_id where d.user_id = r2 and c.order_id = o3)
        and not exists (select 1 from claimed2 c join rider_push_devices d on d.id = c.device_id where d.user_id = r1);
  out := out || 'P7_busy_excluded=' || coalesce(ok::text,'NULL') || ';'; if not coalesce(ok,false) then fails := fails || 'P7 '; end if;

  -- P8 privileges: clients cannot call service functions or read the tables
  ok := not has_function_privilege('authenticated', 'rider_push_claim(integer)', 'execute')
    and not has_function_privilege('anon', 'rider_push_claim(integer)', 'execute')
    and not has_function_privilege('authenticated', 'rider_push_record(uuid,uuid,text,text,text)', 'execute')
    and has_function_privilege('authenticated', 'rider_register_push_token(text,text,text)', 'execute')
    and not has_table_privilege('authenticated', 'rider_push_devices', 'select')
    and not has_table_privilege('authenticated', 'rider_push_outbox', 'select');
  out := out || 'P8_privileges=' || coalesce(ok::text,'NULL') || ';'; if not coalesce(ok,false) then fails := fails || 'P8 '; end if;

  raise exception 'RESULT % :: %', case when fails = '' then 'ALL PASS' else 'FAILED[' || fails || ']' end, out;
end $$;
