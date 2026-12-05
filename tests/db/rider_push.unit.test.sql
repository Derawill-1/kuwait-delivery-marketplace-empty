-- Portable test of the push migration using only direct inserts (no vendor RPCs). Runs on a scratch PostgreSQL with
-- minimal stand-ins for rider_profiles, rider_tasks, delivery_orders, notifications, rabta_dispatch_allowed and
-- rabta_notify (see tests/db/README-push.md). One transaction ending in an exception: nothing is kept.
do $$
declare
  r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); r3 uuid := gen_random_uuid(); v uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); b1 uuid := gen_random_uuid(); ob uuid; n int; ok boolean; fails text := ''; out text := '';
  rec record; blocked boolean; d1 uuid; d2 uuid;
  tokA text := 'ExponentPushToken[AAAAAAAAAAAAAAAAAAAAAA]'; tokB text := 'ExponentPushToken[BBBBBBBBBBBBBBBBBBBBBB]'; tokC text := 'ExponentPushToken[CCCCCCCCCCCCCCCCCCCCCC]';
begin
  insert into auth.users(id,email) values (r1,'1@x'),(r2,'2@x'),(r3,'3@x'),(v,'v@x');
  insert into rider_profiles(user_id,verification_status) values (r1,'approved'),(r2,'approved'),(r3,'submitted');

  -- U1 registration: valid, malformed, non-rider, token reassignment
  perform set_config('request.jwt.claim.sub', r1::text, true);
  perform rider_register_push_token(tokA, 'android', 'Pixel');
  blocked := false; begin perform rider_register_push_token('bogus', 'android'); exception when others then blocked := true; end; ok := blocked;
  blocked := false; begin perform rider_register_push_token(tokB, 'windows'); exception when others then blocked := true; end; ok := ok and blocked;
  perform set_config('request.jwt.claim.sub', v::text, true);
  blocked := false; begin perform rider_register_push_token(tokB, 'android'); exception when others then blocked := true; end; ok := ok and blocked;
  perform set_config('request.jwt.claim.sub', '', true);
  blocked := false; begin perform rider_register_push_token(tokB, 'android'); exception when others then blocked := true; end; ok := ok and blocked;
  perform set_config('request.jwt.claim.sub', r2::text, true);
  perform rider_register_push_token(tokB, 'android'); perform rider_register_push_token(tokC, 'ios');
  perform set_config('request.jwt.claim.sub', r3::text, true);
  perform rider_register_push_token('ExponentPushToken[DDDDDDDDDDDDDDDDDDDDDD]', 'android');
  perform set_config('request.jwt.claim.sub', r2::text, true);
  perform rider_register_push_token(tokA, 'android');
  ok := ok and (select user_id from rider_push_devices where expo_push_token = tokA) = r2;
  perform set_config('request.jwt.claim.sub', r1::text, true);
  perform rider_register_push_token(tokA, 'android');
  ok := ok and (select user_id from rider_push_devices where expo_push_token = tokA) = r1;
  out := out || 'U1_register=' || coalesce(ok::text,'NULL') || ';'; if not coalesce(ok,false) then fails := fails || 'U1 '; end if;

  -- U2 enqueue only when dispatchable (paid AND pending); never for unpaid / awaiting verification
  insert into delivery_orders(id,vendor_user_id,status,payment_status) values (o1, v, 'awaiting_verification', 'unpaid');
  select count(*) into n from rider_push_outbox; ok := n = 0;
  update delivery_orders set payment_status = 'paid' where id = o1;        -- paid but still awaiting_verification
  select count(*) into n from rider_push_outbox; ok := ok and n = 0;
  update delivery_orders set status = 'pending' where id = o1;             -- now dispatchable
  select count(*) into n from rider_push_outbox; ok := ok and n = 1;
  update delivery_orders set customer_name = 'x' where id = o1;            -- unrelated update: no duplicate
  update delivery_orders set status = 'pending' where id = o1;
  select count(*) into n from rider_push_outbox; ok := ok and n = 1;
  update delivery_orders set status = 'cancelled' where id = o1;           -- leaving and re-entering must not duplicate
  update delivery_orders set status = 'pending' where id = o1;
  select count(*) into n from rider_push_outbox; ok := ok and n = 1;
  out := out || 'U2_enqueue_gating=' || ok || ';'; if not ok then fails := fails || 'U2 '; end if;

  -- pending but UNPAID must not enqueue (payment gate on its own); paying it then enqueues exactly once
  insert into delivery_orders(id,vendor_user_id,status,payment_status) values (gen_random_uuid(), v, 'pending', 'unpaid');
  select count(*) into n from rider_push_outbox; ok := n = 1;
  update delivery_orders set payment_status = 'paid' where status = 'pending' and payment_status = 'unpaid';
  select count(*) into n from rider_push_outbox; ok := ok and n = 2;
  out := out || 'U2b_payment_gate=' || ok || ';'; if not ok then fails := fails || 'U2b '; end if;

  -- U3 bulk: three paid orders in one batch produce ONE outbox row; size counted at claim
  insert into delivery_orders(vendor_user_id,status,payment_status,batch_id) values (v,'pending','paid',b1),(v,'pending','paid',b1),(v,'pending','paid',b1);
  select count(*) into n from rider_push_outbox where batch_id = b1; ok := n = 1;
  out := out || 'U3_bulk_single_row=' || ok || ';'; if not ok then fails := fails || 'U3 '; end if;

  -- U4 eligibility: approved riders with enabled devices only; service role only
  perform set_config('request.jwt.claim.role', 'service_role', true);
  create temp table claimed on commit drop as select * from rider_push_claim(10);
  select count(device_id) into n from claimed;
  ok := n = 9 and not exists (select 1 from claimed c join rider_push_devices d on d.id = c.device_id where d.user_id = r3)
        and (select max(order_count) from claimed where batch_id = b1) = 3;   -- 3 outbox rows x 3 devices
  out := out || 'U4_eligible_rows=' || n || ';'; if not coalesce(ok,false) then fails := fails || 'U4 '; end if;

  -- U5 record: one history row per rider per outbox (r2 has two devices), no duplicate claim afterwards
  ob := (select outbox_id from claimed where order_id = o1 limit 1);
  for rec in select * from claimed where outbox_id = ob loop
    perform rider_push_record(rec.outbox_id, rec.device_id, 'tk-' || rec.device_id, 'sent', null);
  end loop;
  select count(*) into n from notifications where kind = 'new_delivery' and data->>'outbox_id' = ob::text;
  ok := n = 2;
  perform rider_push_finish(ob, 'done', null);
  perform rider_push_finish((select outbox_id from claimed where batch_id = b1 limit 1), 'done', null);
  select count(device_id) into n from rider_push_claim(10); ok := ok and n = 0;
  out := out || 'U5_history_and_no_dupes=' || ok || ';'; if not ok then fails := fails || 'U5 '; end if;

  -- U6 invalid token disables at once; repeated errors disable at the 5th; re-registering re-enables
  select id into d1 from rider_push_devices where expo_push_token = tokC;
  perform rider_push_record(ob, d1, null, 'invalid_token', 'DeviceNotRegistered');
  select id into d2 from rider_push_devices where expo_push_token = tokB;
  perform rider_push_record(ob, d2, null, 'error', 'e1');
  ok := (select enabled from rider_push_devices where id = d2);
  for n in 2..5 loop perform rider_push_record(ob, d2, null, 'error', 'e' || n); end loop;
  ok := ok and not (select enabled from rider_push_devices where id = d1) and not (select enabled from rider_push_devices where id = d2);
  perform set_config('request.jwt.claim.sub', r2::text, true);
  perform rider_register_push_token(tokB, 'android');
  ok := ok and (select enabled and failure_count = 0 from rider_push_devices where id = d2);
  out := out || 'U6_invalid_tokens=' || coalesce(ok::text,'NULL') || ';'; if not coalesce(ok,false) then fails := fails || 'U6 '; end if;

  -- U7 busy rider excluded; order no longer pending excluded
  insert into rider_tasks(rider_user_id,status) values (r1,'accepted');
  insert into delivery_orders(id,vendor_user_id,status,payment_status) values (gen_random_uuid(), v, 'pending', 'paid');
  drop table claimed; create temp table claimed2 on commit drop as select * from rider_push_claim(10);
  ok := exists (select 1 from claimed2 c join rider_push_devices d on d.id = c.device_id where d.user_id = r2)
        and not exists (select 1 from claimed2 c join rider_push_devices d on d.id = c.device_id where d.user_id = r1);
  out := out || 'U7_busy_excluded=' || coalesce(ok::text,'NULL') || ';'; if not coalesce(ok,false) then fails := fails || 'U7 '; end if;

  -- U9 nobody eligible: the outbox row is still returned (device NULL) so it can be closed; 5 attempts then failed
  update rider_push_devices set enabled = false;
  insert into delivery_orders(id,vendor_user_id,status,payment_status) values (gen_random_uuid(), v, 'pending', 'paid');
  create temp table claimed3 on commit drop as select * from rider_push_claim(10);
  ok := exists (select 1 from claimed3 where device_id is null) and not exists (select 1 from claimed3 where device_id is not null);
  ob := (select outbox_id from claimed3 limit 1);
  for n in 1..5 loop
    perform rider_push_finish(ob, 'pending', 'retry');
    perform rider_push_claim(10);
  end loop;
  perform rider_push_claim(10);
  ok := ok and (select status from rider_push_outbox where id = ob) = 'failed';
  out := out || 'U9_no_eligible_closes=' || coalesce(ok::text,'NULL') || ';'; if not coalesce(ok,false) then fails := fails || 'U9 '; end if;

  -- U8 privileges as real roles
  ok := not has_function_privilege('authenticated', 'rider_push_claim(integer)', 'execute')
    and not has_function_privilege('anon', 'rider_push_claim(integer)', 'execute')
    and not has_function_privilege('authenticated', 'rider_push_record(uuid,uuid,text,text,text)', 'execute')
    and not has_function_privilege('authenticated', 'rider_push_finish(uuid,text,text)', 'execute')
    and not has_function_privilege('authenticated', 'rider_push_pending_receipts(integer)', 'execute')
    and not has_function_privilege('authenticated', 'rider_push_apply_receipt(uuid,boolean,text,boolean)', 'execute')
    and has_function_privilege('service_role', 'rider_push_claim(integer)', 'execute')
    and has_function_privilege('authenticated', 'rider_register_push_token(text,text,text)', 'execute')
    and not has_table_privilege('authenticated', 'rider_push_devices', 'select')
    and not has_table_privilege('anon', 'rider_push_outbox', 'select')
    and not has_table_privilege('authenticated', 'rider_push_deliveries', 'select');
  out := out || 'U8_privileges=' || coalesce(ok::text,'NULL') || ';'; if not coalesce(ok,false) then fails := fails || 'U8 '; end if;

  raise exception 'RESULT % :: %', case when fails = '' then 'ALL PASS' else 'FAILED[' || fails || ']' end, out;
end $$;
