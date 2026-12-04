-- RABTA payment-first regression test (database level). Runs entirely inside one transaction that ENDS WITH AN
-- EXCEPTION, so nothing is ever kept. Safe fixtures only (fake auth users). Expected final message: "ALL PASS".
do $$
declare
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); r1 uuid := gen_random_uuid();
  out text := ''; fails text := '';
  one jsonb := '[{"customer_name":"A","customer_mobile":"+96560000001","delivery_address":"x","delivery_lat":29.35,"delivery_lng":48.0,"schedule_type":"instant"}]';
  two jsonb := '[{"customer_name":"A","customer_mobile":"+96560000001","delivery_address":"x","delivery_lat":29.35,"delivery_lng":48.0,"schedule_type":"instant"},{"customer_name":"B","customer_mobile":"+96560000002","delivery_address":"y","delivery_lat":29.34,"delivery_lng":48.01,"schedule_type":"instant"}]';
  leg1 jsonb := '[{"km":4.5,"minutes":9}]';
  leg2 jsonb := '[{"km":4.5,"minutes":9},{"km":3,"minutes":6}]';
  res jsonb; res2 jsonb; n int; s text; oid uuid; pid uuid; bal numeric; bal0 numeric; ok boolean;
begin
  insert into auth.users(id,email,aud,role) values (u1,'p1@x.test','authenticated','authenticated'),(u2,'p2@x.test','authenticated','authenticated'),(u3,'p3@x.test','authenticated','authenticated'),(r1,'r1@x.test','authenticated','authenticated');
  insert into vendor_profiles(user_id,vendor_number,business_name,location_address,location_lat,location_lng) values
    (u1,'T1','Test One','addr',29.3759,47.9774),(u2,'T2','Test Two','addr',29.3759,47.9774),(u3,'T3','Test Three','addr',29.3759,47.9774);
  insert into rider_profiles(user_id,verification_status) values (r1,'approved');

  -- A. gate is unconditional
  ok := not rabta_dispatch_allowed('awaiting_verification') and not rabta_dispatch_allowed('unpaid') and not rabta_dispatch_allowed(null) and rabta_dispatch_allowed('paid');
  out := out || 'A_gate:' || ok || ';'; if not ok then fails := fails || 'A '; end if;

  -- B. single, zero credit, payment reference -> order exists, awaiting verification, hidden from riders
  perform set_config('request.jwt.claim.sub', u1::text, true);
  res := vendor_submit_order_with_payment(one, leg1, null, 1, 'TX-1', 'key-1');
  oid := (res->'orders'->0->>'id')::uuid;
  select payment_status into s from delivery_orders where id = oid;
  ok := (res->>'paid')::boolean = false and s = 'awaiting_verification' and (res->>'amount_due')::numeric > 0
        and (select status from vendor_payment_records where order_ids @> array[oid]) = 'pending_review'
        and (select review_deadline from vendor_payment_records where order_ids @> array[oid]) between now() + interval '9 minutes' and now() + interval '11 minutes'
        and not exists (select 1 from vendor_wallet_transactions where vendor_user_id = u1 and transaction_type = 'wallet_use');
  out := out || 'B_create_awaiting:' || ok || ';'; if not ok then fails := fails || 'B '; end if;
  perform set_config('request.jwt.claim.sub', r1::text, true);
  ok := jsonb_array_length(rider_available_tasks()) = 0;
  begin perform rider_accept_task(oid, null); ok := false; exception when others then null; end;
  out := out || 'B_hidden_from_riders:' || ok || ';'; if not ok then fails := fails || 'B2 '; end if;

  -- C. idempotent replay
  perform set_config('request.jwt.claim.sub', u1::text, true);
  res2 := vendor_submit_order_with_payment(one, leg1, null, 1, 'TX-1', 'key-1');
  ok := (res2->>'replayed')::boolean and (res2->'orders'->0->>'id') = (res->'orders'->0->>'id')
        and (select count(*) from delivery_orders where vendor_user_id = u1) = 1
        and (select count(*) from vendor_payment_records where vendor_user_id = u1) = 1;
  out := out || 'C_idempotent:' || ok || ';'; if not ok then fails := fails || 'C '; end if;

  -- D. missing reference -> nothing is created
  ok := false;
  begin perform vendor_submit_order_with_payment(one, leg1, null, 1, '  ', 'key-2'); exception when others then ok := true; end;
  ok := ok and (select count(*) from delivery_orders where vendor_user_id = u1) = 1;
  out := out || 'D_no_ref_no_order:' || ok || ';'; if not ok then fails := fails || 'D '; end if;

  -- E. duplicate transaction id with a different key -> rejected, nothing created
  ok := false;
  begin perform vendor_submit_order_with_payment(one, leg1, null, 1, 'TX-1', 'key-3'); exception when others then ok := true; end;
  ok := ok and (select count(*) from delivery_orders where vendor_user_id = u1) = 1 and (select count(*) from vendor_payment_records where vendor_user_id = u1) = 1;
  out := out || 'E_duplicate_txid:' || ok || ';'; if not ok then fails := fails || 'E '; end if;

  -- J. Pay/Apply Credit never cancels (zero credit, awaiting order)
  res2 := vendor_pay_orders_with_credit(array[oid]);
  select status, payment_status into s, n from (select status, 0 as payment_status from delivery_orders where id = oid) x;
  ok := (select status from delivery_orders where id = oid) = 'pending' and (select payment_status from delivery_orders where id = oid) = 'awaiting_verification'
        and (res2->>'credit_applied')::numeric = 0;
  out := out || 'J_pay_does_not_cancel:' || ok || ';'; if not ok then fails := fails || 'J '; end if;

  -- F. admin confirms -> order paid and released to the rider queue
  update vendor_payment_records set status = 'confirmed', reviewed_at = now() where order_ids @> array[oid];
  ok := (select payment_status from delivery_orders where id = oid) = 'paid';
  perform set_config('request.jwt.claim.sub', r1::text, true);
  ok := ok and jsonb_array_length(rider_available_tasks()) = 1;
  out := out || 'F_confirm_releases:' || ok || ';'; if not ok then fails := fails || 'F '; end if;

  -- G. rejection never releases
  perform set_config('request.jwt.claim.sub', u1::text, true);
  res := vendor_submit_order_with_payment(one, leg1, null, 1, 'TX-2', 'key-4');
  oid := (res->'orders'->0->>'id')::uuid;
  update vendor_payment_records set status = 'rejected', review_note = 'no match' where order_ids @> array[oid];
  perform set_config('request.jwt.claim.sub', r1::text, true);
  ok := (select payment_status from delivery_orders where id = oid) = 'unpaid' and jsonb_array_length(rider_available_tasks()) = 1;
  out := out || 'G_reject_not_released:' || ok || ';'; if not ok then fails := fails || 'G '; end if;

  -- H. expiry (server clock) never releases; late confirmation credits wallet only
  perform set_config('request.jwt.claim.sub', u1::text, true);
  res := vendor_submit_order_with_payment(one, leg1, null, 1, 'TX-3', 'key-5');
  oid := (res->'orders'->0->>'id')::uuid;
  update vendor_payment_records set review_deadline = now() - interval '1 minute' where order_ids @> array[oid];
  n := rabta_expire_overdue_vendor_payments();
  ok := n = 1 and (select status from vendor_payment_records where order_ids @> array[oid]) = 'expired'
        and (select payment_status from delivery_orders where id = oid) = 'unpaid';
  update vendor_payment_records set status = 'confirmed' where order_ids @> array[oid];
  ok := ok and (select payment_status from delivery_orders where id = oid) = 'unpaid'
        and exists (select 1 from vendor_wallet_transactions where idempotency_key = 'payment:' || (select id from vendor_payment_records where order_ids @> array[oid])::text);
  perform set_config('request.jwt.claim.sub', r1::text, true);
  ok := ok and jsonb_array_length(rider_available_tasks()) = 1;
  out := out || 'H_expiry_not_released:' || ok || ';'; if not ok then fails := fails || 'H '; end if;

  -- I. wallet credit: partial and sufficient (vendor u2)
  perform set_config('request.jwt.claim.sub', u2::text, true);
  insert into vendor_wallet_transactions(vendor_user_id,direction,transaction_type,amount,idempotency_key) values (u2,'credit','payment',0.200,'seed-u2-1');
  res := vendor_submit_order_with_payment(one, leg1, null, 1, 'TX-4', 'key-6');
  oid := (res->'orders'->0->>'id')::uuid;
  ok := (res->>'credit_applied')::numeric = 0.200 and (res->>'paid')::boolean = false
        and (res->>'amount_due')::numeric = round((select rabta_service_fee from delivery_orders where id = oid) - 0.200, 3)
        and (select amount from vendor_payment_records where order_ids @> array[oid]) = (res->>'amount_due')::numeric;
  out := out || 'I_partial_credit:' || ok || ';'; if not ok then fails := fails || 'I1 '; end if;

  insert into vendor_wallet_transactions(vendor_user_id,direction,transaction_type,amount,idempotency_key) values (u2,'credit','payment',5.000,'seed-u2-2');
  select coalesce(sum(case when direction='credit' then amount else -amount end),0) into bal0 from vendor_wallet_transactions where vendor_user_id = u2;
  res := vendor_submit_order_with_payment(one, leg1, null, 1, null, 'key-7');
  oid := (res->'orders'->0->>'id')::uuid;
  ok := (res->>'paid')::boolean and (select payment_status from delivery_orders where id = oid) = 'paid' and (res->>'payment_id') is null;
  out := out || 'I_sufficient_credit_paid:' || ok || ';'; if not ok then fails := fails || 'I2 '; end if;

  -- K/L. cancel restores credit exactly once; cancelled order cannot be paid again
  select coalesce(sum(case when direction='credit' then amount else -amount end),0) into bal from vendor_wallet_transactions where vendor_user_id = u2;
  res2 := rabta_vendor_cancel_order(oid, 'test cancellation');
  ok := (select status from delivery_orders where id = oid) = 'cancelled'
        and (select count(*) from vendor_wallet_transactions where idempotency_key = 'cancel-refund:' || oid::text) = 1;
  begin perform rabta_vendor_cancel_order(oid, 'second attempt'); ok := false; exception when others then null; end;
  ok := ok and (select count(*) from vendor_wallet_transactions where idempotency_key = 'cancel-refund:' || oid::text) = 1;
  out := out || 'K_refund_once:' || ok || ';'; if not ok then fails := fails || 'K '; end if;
  res2 := vendor_pay_orders_with_credit(array[oid]);
  ok := (select status from delivery_orders where id = oid) = 'cancelled' and (select payment_status from delivery_orders where id = oid) = 'refunded';
  out := out || 'L_cancelled_not_payable:' || ok || ';'; if not ok then fails := fails || 'L '; end if;

  -- M. bulk: one batch, children keep own references, one payment, awaiting verification, hidden
  perform set_config('request.jwt.claim.sub', u3::text, true);
  res := vendor_submit_order_with_payment(two, leg2, '[{"km":4.5,"minutes":9},{"km":4.0,"minutes":8}]', 1, 'TX-5', 'key-8');
  ok := (res->>'batch_number') like 'RBT-%' and jsonb_array_length(res->'orders') = 2
        and (select count(distinct vendor_order_number) from delivery_orders where vendor_user_id = u3) = 2
        and (select count(distinct order_number) from delivery_orders where vendor_user_id = u3) = 1
        and (select count(*) from vendor_payment_records where vendor_user_id = u3) = 1
        and (select count(*) from delivery_orders where vendor_user_id = u3 and payment_status = 'awaiting_verification') = 2;
  out := out || 'M_bulk:' || ok || ';'; if not ok then fails := fails || 'M '; end if;

  raise exception 'RESULT % :: %', case when fails = '' then 'ALL PASS' else 'FAILED[' || fails || ']' end, out;
end $$;
