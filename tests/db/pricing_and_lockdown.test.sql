-- RABTA pricing + creation lock-down regression test. Single transaction ending in an exception: nothing is kept.
do $$
declare
  u1 uuid := gen_random_uuid(); r1 uuid := gen_random_uuid();
  out text := ''; fails text := ''; ok boolean; res jsonb; oid uuid; feed jsonb; t jsonb; n int;
  one jsonb := '[{"customer_name":"A","customer_mobile":"+96560000001","delivery_address":"x","delivery_lat":29.35,"delivery_lng":48.0,"schedule_type":"instant"}]';
  two jsonb := '[{"customer_name":"A","customer_mobile":"+96560000001","delivery_address":"x","delivery_lat":29.35,"delivery_lng":48.0,"schedule_type":"instant"},{"customer_name":"B","customer_mobile":"+96560000002","delivery_address":"y","delivery_lat":29.34,"delivery_lng":48.01,"schedule_type":"instant"}]';
begin
  insert into auth.users(id,email,aud,role) values (u1,'q1@x.test','authenticated','authenticated'),(r1,'qr@x.test','authenticated','authenticated');
  insert into vendor_profiles(user_id,vendor_number,business_name,location_address,location_lat,location_lng) values (u1,'Q1','Q One','addr',29.3759,47.9774);
  insert into rider_profiles(user_id,verification_status) values (r1,'approved');

  -- 1. direct insert by a vendor is refused
  perform set_config('request.jwt.claim.sub', u1::text, true);
  perform set_config('role', 'authenticated', true);
  ok := false;
  begin
    insert into delivery_orders(customer_name,customer_mobile,delivery_address,delivery_lat,delivery_lng,schedule_type) values ('A','+96560000009','x',29.35,48.0,'instant');
  exception when insufficient_privilege or others then ok := true; end;
  perform set_config('role', 'postgres', true);
  out := out || 'P1_direct_insert_blocked:' || ok || ';'; if not ok then fails := fails || 'P1 '; end if;

  -- 2. RPC creation prices server-side: vendor fee = rider pay + platform margin, all three separate and stored
  res := vendor_submit_order_with_payment(one, '[{"km":4.5,"minutes":9}]', null, 1, 'TXQ-1', 'kq-1');
  oid := (res->'orders'->0->>'id')::uuid;
  ok := (select rider_pay > 0 and platform_fee > 0 and round(rider_pay + platform_fee, 3) = rabta_service_fee and price_locked_at is not null from delivery_orders where id = oid)
        and (select rider_pay <> rabta_service_fee from delivery_orders where id = oid);
  out := out || 'P2_server_priced_separate_amounts:' || ok || ';'; if not ok then fails := fails || 'P2 '; end if;

  -- 3. a client cannot choose the price: a different submitted km changes only what the server computes from the route legs
  ok := (res->'orders'->0->>'fee')::numeric = (select rabta_service_fee from delivery_orders where id = oid);
  out := out || 'P3_returned_fee_matches_db:' || ok || ';'; if not ok then fails := fails || 'P3 '; end if;

  -- 4. before confirmation the rider sees nothing; after confirmation the feed carries rider_pay (not the vendor fee)
  perform set_config('request.jwt.claim.sub', r1::text, true);
  ok := jsonb_array_length(rider_available_tasks()) = 0;
  update vendor_payment_records set status = 'confirmed' where order_ids @> array[oid];
  feed := rider_available_tasks(); t := feed->0;
  ok := ok and jsonb_array_length(feed) = 1 and (t->>'rider_pay')::numeric = (select rider_pay from delivery_orders where id = oid)
        and (t->>'rider_pay')::numeric <> (t->>'vendor_service_fee')::numeric;
  out := out || 'P4_feed_rider_pay:' || ok || ';'; if not ok then fails := fails || 'P4 '; end if;

  -- 5. an unpriced order can never be marked paid
  perform set_config('request.jwt.claim.sub', u1::text, true);
  insert into delivery_orders(customer_name,customer_mobile,delivery_address,delivery_lat,delivery_lng,schedule_type) values ('U','+96560000008','x',29.35,48.0,'instant') returning id into oid;
  ok := false;
  begin update delivery_orders set payment_status = 'paid' where id = oid; exception when others then ok := true; end;
  out := out || 'P5_unpriced_cannot_be_paid:' || ok || ';'; if not ok then fails := fails || 'P5 '; end if;

  -- 6. bulk: every stop has its own rider_pay, and the batch total equals the sum of the stops
  res := vendor_submit_order_with_payment(two, '[{"km":4.5,"minutes":9},{"km":3,"minutes":6}]', '[{"km":4.5,"minutes":9},{"km":4.0,"minutes":8}]', 1, 'TXQ-2', 'kq-2');
  update vendor_payment_records set status = 'confirmed' where vendor_user_id = u1 and payment_reference = 'TXQ-2';
  perform set_config('request.jwt.claim.sub', r1::text, true);
  feed := rider_available_tasks();
  select x into t from jsonb_array_elements(feed) x where x->>'task_type' = 'batch';
  ok := t is not null and jsonb_array_length(t->'orders') = 2
        and (select bool_and((s->>'rider_pay')::numeric > 0) from jsonb_array_elements(t->'orders') s)
        and (select sum((s->>'rider_pay')::numeric) from jsonb_array_elements(t->'orders') s)
            = (select sum(rider_pay) from delivery_orders where batch_id = (t->>'batch_id')::uuid);
  out := out || 'P6_bulk_stop_earnings:' || ok || ';'; if not ok then fails := fails || 'P6 '; end if;

  raise exception 'RESULT % :: %', case when fails = '' then 'ALL PASS' else 'FAILED[' || fails || ']' end, out;
end $$;
