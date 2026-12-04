-- RABTA Admin: cancelled orders view, resolution cases and replacement orders.
-- Impact: adds table cancelled_order_cases (RPC-only, RLS on, no client policies) and three SECURITY DEFINER RPCs.
-- Rules preserved: a cancelled order is never reactivated; a replacement is a NEW order (new RBT number, new vendor
-- reference) copied from the prior details, priced server-side and created UNPAID, so it follows payment-first
-- verification and cannot reach riders until the vendor's payment is confirmed. Refund amounts are read from the
-- wallet ledger (never recomputed). Rollback: drop the three functions and the table; no existing data is changed.

create table if not exists public.cancelled_order_cases (
  order_id uuid primary key references public.delivery_orders(id) on delete restrict,
  status text not null default 'open' check (status in ('open','reviewing','resolved')),
  resolution_note text,
  replacement_order_id uuid references public.delivery_orders(id) on delete set null,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.cancelled_order_cases enable row level security;
revoke all on public.cancelled_order_cases from anon, authenticated;

create or replace function public.rabta_admin_list_cancelled_orders(p_search text default null)
returns table(
  order_id uuid, order_number text, vendor_order_number text, vendor_name text, vendor_number text,
  customer_name text, cancelled_at timestamptz, reason text, service_fee numeric, payment_status text,
  refund_amount numeric, charge_amount numeric, case_status text, resolution_note text,
  replacement_order_id uuid, replacement_order_number text, replacement_vendor_order_number text)
language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(trim(coalesce(p_search,'')), '');
begin
  if auth.uid() is null or not (public.rabta_admin_has_permission('orders.view') or public.rabta_admin_has_permission('disputes.view')) then
    raise exception 'Not authorized to view cancelled orders';
  end if;
  return query
    select o.id, o.order_number, o.vendor_order_number, v.business_name, v.vendor_number, o.customer_name,
           o.updated_at,
           (select l.details->>'reason' from public.admin_audit_log l
             where l.target_id = o.id::text and l.action like 'vendor_order.cancelled%' order by l.created_at desc limit 1),
           o.rabta_service_fee, o.payment_status,
           coalesce((select sum(t.amount) from public.vendor_wallet_transactions t
                      where t.order_id = o.id and t.transaction_type = 'cancellation_credit'), 0),
           coalesce((select sum(c.amount) from public.vendor_outstanding_charges c
                      where c.order_id = o.id and c.charge_type = 'cancellation'), 0),
           coalesce(c.status, 'open'), c.resolution_note, c.replacement_order_id, r.order_number, r.vendor_order_number
      from public.delivery_orders o
      left join public.vendor_profiles v on v.user_id = o.vendor_user_id
      left join public.cancelled_order_cases c on c.order_id = o.id
      left join public.delivery_orders r on r.id = c.replacement_order_id
     where o.status = 'cancelled'
       and (q is null or o.order_number ilike '%'||q||'%' or coalesce(o.vendor_order_number,'') ilike '%'||q||'%'
            or coalesce(v.business_name,'') ilike '%'||q||'%' or coalesce(v.vendor_number,'') ilike '%'||q||'%'
            or o.customer_name ilike '%'||q||'%')
     order by o.updated_at desc limit 200;
end $$;

create or replace function public.rabta_admin_resolve_cancelled_order(p_order_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_note text := nullif(trim(coalesce(p_note,'')),''); v_old text;
begin
  if auth.uid() is null or not (public.rabta_admin_has_permission('disputes.manage') or public.rabta_admin_has_permission('orders.manage')) then
    raise exception 'Not authorized to resolve cancelled orders';
  end if;
  if p_status not in ('open','reviewing','resolved') then raise exception 'Invalid case status'; end if;
  if p_status = 'resolved' and v_note is null then raise exception 'A resolution note is required'; end if;
  if not exists (select 1 from public.delivery_orders where id = p_order_id and status = 'cancelled') then
    raise exception 'Only cancelled orders have a cancellation case';
  end if;
  select status into v_old from public.cancelled_order_cases where order_id = p_order_id;
  insert into public.cancelled_order_cases(order_id, status, resolution_note, updated_by)
       values (p_order_id, p_status, v_note, auth.uid())
  on conflict (order_id) do update set status = excluded.status, resolution_note = excluded.resolution_note,
       updated_by = excluded.updated_by, updated_at = now();
  insert into public.admin_audit_log(actor_id, action, target_type, target_id, details)
       values (auth.uid(), 'cancelled_order.case_updated', 'order', p_order_id::text,
               jsonb_build_object('from', coalesce(v_old,'open'), 'to', p_status, 'note', v_note));
end $$;

-- Creates a NEW unpaid order from a cancelled one. The cancelled order itself is never touched.
create or replace function public.rabta_admin_create_replacement_order(p_order_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = 'public' as $$
declare
  o public.delivery_orders%rowtype; v_new public.delivery_orders%rowtype; v_admin uuid := auth.uid();
  v_sched text; v_date date; v_ws time; v_we time; v_q jsonb;
begin
  if v_admin is null or not (public.rabta_admin_has_permission('disputes.manage') or public.rabta_admin_has_permission('orders.manage')) then
    raise exception 'Not authorized to create replacement orders';
  end if;
  select * into o from public.delivery_orders where id = p_order_id for update;
  if not found or o.status <> 'cancelled' then raise exception 'Only a cancelled order can be replaced'; end if;
  if o.batch_id is not null then raise exception 'Replace a bulk delivery as a single delivery; create it from its own details'; end if;
  if exists (select 1 from public.cancelled_order_cases where order_id = p_order_id and replacement_order_id is not null) then
    raise exception 'A replacement order was already created for this cancelled order';
  end if;
  if o.route_distance_km is null or o.estimated_duration_minutes is null then
    raise exception 'The cancelled order has no stored route, so a replacement cannot be priced';
  end if;
  -- keep the original schedule only if it is still in the future (Kuwait time); otherwise send it as an instant request
  v_sched := o.schedule_type; v_date := o.scheduled_date; v_ws := o.delivery_window_start; v_we := o.delivery_window_end;
  if o.schedule_type = 'scheduled' and (o.scheduled_date is null or o.scheduled_date <= (now() at time zone 'Asia/Kuwait')::date) then
    v_sched := 'instant'; v_date := null; v_ws := null; v_we := null;
  elsif o.schedule_type = 'same_day' then
    v_sched := 'instant'; v_date := null; v_ws := null; v_we := null;
  end if;
  -- the insert trigger assigns the vendor from the session user, so act as the vendor for this transaction only
  perform set_config('request.jwt.claim.sub', o.vendor_user_id::text, true);
  insert into public.delivery_orders(customer_name, customer_mobile, delivery_address, delivery_area, delivery_block,
       delivery_street, delivery_building, delivery_instructions, delivery_lat, delivery_lng, pickup_instructions,
       schedule_type, scheduled_date, delivery_window_start, delivery_window_end, source_channel)
  values (o.customer_name, o.customer_mobile, o.delivery_address, o.delivery_area, o.delivery_block,
       o.delivery_street, o.delivery_building, o.delivery_instructions, o.delivery_lat, o.delivery_lng, o.pickup_instructions,
       v_sched, v_date, v_ws, v_we, o.source_channel)
  returning * into v_new;
  v_q := public.rabta_price_my_order(v_new.id, o.route_distance_km, o.estimated_duration_minutes, 1);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.cancelled_order_cases(order_id, status, resolution_note, replacement_order_id, updated_by)
       values (p_order_id, 'resolved', coalesce(nullif(trim(coalesce(p_note,'')),''), 'Replacement order created'), v_new.id, v_admin)
  on conflict (order_id) do update set status = 'resolved', replacement_order_id = excluded.replacement_order_id,
       resolution_note = excluded.resolution_note, updated_by = excluded.updated_by, updated_at = now();
  perform public.rabta_notify(o.vendor_user_id, 'replacement_order_created', 'A replacement request was created for you',
       'RABTA created a new request ' || v_new.order_number || ' to replace the cancelled one. Pay for it to send it to riders.',
       'orders', v_new.id, jsonb_build_object('replaces', p_order_id));
  insert into public.admin_audit_log(actor_id, action, target_type, target_id, details)
       values (v_admin, 'cancelled_order.replacement_created', 'order', p_order_id::text,
               jsonb_build_object('new_order_id', v_new.id, 'new_order_number', v_new.order_number, 'price', v_q->'vendor_total'));
  return jsonb_build_object('order_id', v_new.id, 'order_number', v_new.order_number,
                            'vendor_order_number', (select vendor_order_number from public.delivery_orders where id = v_new.id),
                            'price', v_q->'vendor_total');
end $$;

revoke all on function public.rabta_admin_list_cancelled_orders(text), public.rabta_admin_resolve_cancelled_order(uuid,text,text),
  public.rabta_admin_create_replacement_order(uuid,text) from public, anon;
grant execute on function public.rabta_admin_list_cancelled_orders(text), public.rabta_admin_resolve_cancelled_order(uuid,text,text),
  public.rabta_admin_create_replacement_order(uuid,text) to authenticated;
