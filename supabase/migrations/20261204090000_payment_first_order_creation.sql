-- RABTA payment-first order creation (approved Option A)
--
-- Sequence: vendor quotes -> sees amount after wallet credit -> pays by transfer and submits the transaction ID ->
-- ONLY THEN the order (or bulk batch) and its payment record are created, in one transaction, in the explicit
-- state payment_status = 'awaiting_verification'. Admin confirms or rejects; unconfirmed/rejected/expired payments never
-- release the order. Dispatch to riders requires payment_status = 'paid' unconditionally (backend enforced).
--
-- Safety: additive. No data is deleted or reset. The live database had 0 orders and 0 payment records when applied.
-- Rollback: restore rabta_dispatch_allowed() to its previous body (paid OR require_payment_before_dispatch < 1),
-- restore credit_wallet_on_payment_confirmed() / rabta_admin_review_vendor_payment() from the previous migrations,
-- cron.unschedule('rabta-expire-vendor-payments'), then drop the new RPCs, table and columns.

-- 1. Review-window policy (server clock). 10 minutes, editable like other pricing parameters.
insert into public.rabta_pricing_params (key, value)
values ('payment_review_minutes', 10)
on conflict (key) do nothing;

-- 2. Payment records: expiry state, server-authoritative deadline, idempotency.
alter table public.vendor_payment_records add column if not exists review_deadline timestamptz;

alter table public.vendor_payment_records drop constraint if exists vendor_payment_records_status_check;
alter table public.vendor_payment_records
  add constraint vendor_payment_records_status_check
  check (status = any (array['pending_review'::text, 'confirmed'::text, 'rejected'::text, 'expired'::text]));

-- One submission per (vendor, idempotency key): retries return the stored result instead of duplicating anything.
create table if not exists public.vendor_order_submissions (
  vendor_user_id uuid not null references public.vendor_profiles(user_id) on delete restrict,
  idempotency_key text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (vendor_user_id, idempotency_key)
);
alter table public.vendor_order_submissions enable row level security;
revoke all on public.vendor_order_submissions from anon, authenticated;

-- 3. Dispatch gate: only a confirmed (paid) order can ever reach a rider. No parameter can switch this off.
create or replace function public.rabta_dispatch_allowed(p_payment_status text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(p_payment_status, 'unpaid') = 'paid'
$$;

-- 4. Confirmation / rejection effects. Orders are settled only when the payment was confirmed inside its review window
--    (a late confirmation of an expired payment still credits the money to the wallet but never releases an order).
create or replace function public.credit_wallet_on_payment_confirmed()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.status = 'confirmed' and old.status is distinct from 'confirmed' then
    if not exists (select 1 from public.vendor_wallet_transactions where idempotency_key = 'payment:' || new.id::text) then
      insert into public.vendor_wallet_transactions
        (vendor_user_id, direction, transaction_type, amount, currency, reference, idempotency_key, description, created_by)
      values (new.vendor_user_id, 'credit', 'payment', new.amount, 'KWD', new.payment_reference,
        'payment:' || new.id::text, 'Payment received (' || new.payment_reference || ')', new.reviewed_by);
      perform public.rabta_notify(new.vendor_user_id, 'payment_confirmed', 'Payment received',
        to_char(new.amount, 'FM999990.000') || ' KWD was added to your credit (Transaction ID ' || new.payment_reference || ').',
        'finance', null, jsonb_build_object('payment_id', new.id, 'amount', new.amount));
    end if;
    if new.order_ids is not null and old.status = 'pending_review' then
      perform public.rabta_settle_orders_from_credit(new.vendor_user_id, new.order_ids);
    end if;
  elsif new.status in ('rejected', 'expired') and old.status is distinct from new.status then
    if new.order_ids is not null then
      update public.delivery_orders set payment_status = 'unpaid'
      where id = any(new.order_ids) and payment_status = 'awaiting_verification';
    end if;
    if new.status = 'rejected' then
      perform public.rabta_notify(new.vendor_user_id, 'payment_rejected', 'Payment could not be verified',
        'We could not verify Transaction ID ' || new.payment_reference || '. ' || coalesce(new.review_note, 'Please check the details and send them again.'),
        'finance', null, jsonb_build_object('payment_id', new.id));
    else
      perform public.rabta_notify(new.vendor_user_id, 'payment_expired', 'Payment review window ended',
        'Transaction ID ' || new.payment_reference || ' was not confirmed in time, so your request was not released to riders. Contact RABTA support if you already transferred the money.',
        'finance', null, jsonb_build_object('payment_id', new.id));
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.rabta_admin_review_vendor_payment(p_payment_id uuid, p_decision text, p_note text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if not public.rabta_admin_has_permission('vendor_payments.manage') then
    raise exception 'Not authorized to review vendor payments';
  end if;
  if p_decision not in ('confirmed', 'rejected') then raise exception 'Invalid payment decision'; end if;
  -- An expired payment can still be confirmed (money received late) or rejected; it never releases an order.
  update public.vendor_payment_records
  set status = p_decision, reviewed_at = now(), reviewed_by = auth.uid(),
      review_note = nullif(trim(coalesce(p_note, '')), '')
  where id = p_payment_id and status in ('pending_review', 'expired');
  if not found then raise exception 'Payment not found or already reviewed'; end if;
  perform public.rabta_write_admin_audit('vendor_payment.reviewed', 'vendor_payment', p_payment_id::text,
    jsonb_build_object('decision', p_decision));
end;
$$;

-- 5. Server-side expiry of unreviewed payments (database clock, not a browser countdown).
create or replace function public.rabta_expire_overdue_vendor_payments()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare n integer;
begin
  with expired as (
    update public.vendor_payment_records
    set status = 'expired', reviewed_at = now(), review_note = 'Review window ended before RABTA confirmed this payment.'
    where status = 'pending_review' and review_deadline is not null and review_deadline < now()
    returning id
  )
  select count(*) into n from expired;
  return coalesce(n, 0);
end;
$$;
revoke all on function public.rabta_expire_overdue_vendor_payments() from public, anon, authenticated;
grant execute on function public.rabta_expire_overdue_vendor_payments() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'rabta-expire-vendor-payments';
    perform cron.schedule('rabta-expire-vendor-payments', '* * * * *', 'select public.rabta_expire_overdue_vendor_payments()');
  end if;
end $$;

-- 6. Payment-first creation. One transaction: create order(s) + price + apply credit + create payment record.
create or replace function public.vendor_submit_order_with_payment(
  p_orders jsonb,
  p_legs jsonb,
  p_singles jsonb,
  p_live_factor numeric,
  p_payment_reference text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_vendor uuid := auth.uid();
  v_count integer;
  v_item jsonb;
  v_ref text := nullif(trim(coalesce(p_payment_reference, '')), '');
  v_key text := nullif(trim(coalesce(p_idempotency_key, '')), '');
  v_existing jsonb;
  v_batch jsonb;
  v_batch_number text;
  v_batch_id uuid;
  v_ids uuid[];
  v_settle jsonb;
  v_due numeric;
  v_pay_id uuid;
  v_deadline timestamptz;
  v_minutes numeric;
  v_result jsonb;
  v_orders_out jsonb;
  v_pickup_instructions text;
begin
  if v_vendor is null then raise exception 'Please sign in.'; end if;
  if v_key is null then raise exception 'A request key is required.'; end if;
  if not exists (select 1 from public.vendor_profiles v where v.user_id = v_vendor and v.account_status in ('active', 'pending')) then
    raise exception 'Your account cannot create requests right now. Contact RABTA support.';
  end if;

  perform pg_advisory_xact_lock(hashtext('rabta-order-submission:' || v_vendor::text || ':' || v_key));
  select result into v_existing from public.vendor_order_submissions where vendor_user_id = v_vendor and idempotency_key = v_key;
  if v_existing is not null then
    return v_existing || jsonb_build_object('replayed', true);
  end if;

  if jsonb_typeof(p_orders) is distinct from 'array' then raise exception 'Invalid request data.'; end if;
  v_count := jsonb_array_length(p_orders);
  if v_count < 1 or v_count > 7 then raise exception 'A request needs between 1 and 7 deliveries.'; end if;

  -- Create the delivery (or the whole bulk batch). Any failure below rolls everything back: no order without a payment step.
  if v_count = 1 then
    v_item := p_orders -> 0;
    if nullif(trim(v_item->>'customer_name'), '') is null or nullif(trim(v_item->>'customer_mobile'), '') is null
       or nullif(trim(v_item->>'delivery_address'), '') is null then
      raise exception 'Every delivery needs a customer name, mobile number and delivery address.';
    end if;
    select pickup_instructions into v_pickup_instructions from public.vendor_profiles where user_id = v_vendor;
    insert into public.delivery_orders (
      order_number, customer_name, customer_mobile, delivery_address, delivery_lat, delivery_lng, delivery_area, delivery_block,
      delivery_street, delivery_building, delivery_instructions, pickup_instructions, schedule_type, scheduled_date,
      delivery_window_start, delivery_window_end, pickup_address
    ) values (
      '', trim(v_item->>'customer_name'), trim(v_item->>'customer_mobile'), trim(v_item->>'delivery_address'),
      nullif(v_item->>'delivery_lat', '')::double precision, nullif(v_item->>'delivery_lng', '')::double precision,
      nullif(v_item->>'delivery_area', ''), nullif(v_item->>'delivery_block', ''), nullif(v_item->>'delivery_street', ''),
      nullif(v_item->>'delivery_building', ''), coalesce(v_item->>'delivery_instructions', ''), coalesce(v_pickup_instructions, ''),
      coalesce(v_item->>'schedule_type', 'instant'), nullif(v_item->>'scheduled_date', '')::date,
      nullif(v_item->>'delivery_window_start', '')::time, nullif(v_item->>'delivery_window_end', '')::time, ''
    )
    returning id into v_batch_id;
    v_ids := array[v_batch_id];
    if jsonb_typeof(p_legs) is distinct from 'array' or jsonb_array_length(p_legs) <> 1 then
      raise exception 'The route data does not match the delivery.';
    end if;
    perform public.rabta_price_my_order(v_batch_id,
      (p_legs->0->>'km')::numeric, (p_legs->0->>'minutes')::numeric, coalesce(p_live_factor, 1));
  else
    v_batch := public.create_delivery_batch(p_orders);
    v_batch_number := v_batch->>'batch_number';
    select id into v_batch_id from public.delivery_batches where batch_number = v_batch_number and vendor_user_id = v_vendor;
    select array_agg(id order by vendor_serial, created_at, id) into v_ids from public.delivery_orders where batch_id = v_batch_id;
    perform public.rabta_price_my_batch(v_batch_id, p_legs, p_singles, coalesce(p_live_factor, 1));
  end if;

  -- Wallet credit first (atomic, idempotent inside the settle function). Only these orders are touched.
  v_settle := public.rabta_settle_orders_from_credit(v_vendor, v_ids);
  v_due := coalesce((v_settle->>'remaining_due')::numeric, 0);

  if v_due > 0.0004 then
    if v_ref is null then
      raise exception 'Enter the transaction ID of your transfer to submit this request.';
    end if;
    select value into v_minutes from public.rabta_pricing_params where key = 'payment_review_minutes';
    v_deadline := now() + make_interval(mins => coalesce(v_minutes, 10)::integer);
    begin
      insert into public.vendor_payment_records (vendor_user_id, amount, payment_reference, order_ids, review_deadline)
      values (v_vendor, round(v_due, 3), v_ref, v_ids, v_deadline)
      returning id into v_pay_id;
    exception when unique_violation then
      raise exception 'This transaction ID was already submitted. Use a different transaction ID.';
    end;
    update public.delivery_orders set payment_status = 'awaiting_verification'
    where id = any(v_ids) and vendor_user_id = v_vendor and payment_status = 'unpaid';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'order_number', o.order_number,
           'vendor_order_number', o.vendor_order_number, 'payment_status', o.payment_status,
           'fee', o.rabta_service_fee) order by o.vendor_serial), '[]'::jsonb)
  into v_orders_out from public.delivery_orders o where o.id = any(v_ids);

  v_result := jsonb_build_object(
    'replayed', false,
    'paid', v_due <= 0.0004,
    'amount_due', round(greatest(v_due, 0), 3),
    'credit_applied', coalesce((v_settle->>'credit_applied')::numeric, 0),
    'payment_id', v_pay_id,
    'review_deadline', v_deadline,
    'batch_number', v_batch_number,
    'orders', v_orders_out);

  insert into public.vendor_order_submissions (vendor_user_id, idempotency_key, result) values (v_vendor, v_key, v_result);
  return v_result;
end;
$$;

revoke all on function public.vendor_submit_order_with_payment(jsonb, jsonb, jsonb, numeric, text, text) from public, anon;
grant execute on function public.vendor_submit_order_with_payment(jsonb, jsonb, jsonb, numeric, text, text) to authenticated, service_role;
