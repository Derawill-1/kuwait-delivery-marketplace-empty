-- RABTA order reference system
--
-- RABTA reference (global):  RBT-00001, RBT-00002 ... one shared sequence for every vendor.
--   * single delivery -> delivery_orders.order_number
--   * bulk delivery   -> delivery_batches.batch_number (parent); its child orders carry the same value in order_number
-- Vendor reference (per vendor): PP-00001, PP-00002 ... independent series per vendor, stored permanently in
--   delivery_orders.vendor_order_number. The prefix is stored on vendor_profiles.order_prefix, is unique across vendors
--   (duplicate initials get a numeric suffix: PP, PP2, PP3) and never changes once assigned.
--
-- Safety: nothing is renumbered, deleted or reset. Existing sequences keep their current values (numbers are never reused).
-- New numbers use 5 digits (RBT-00023); numbers above 99999 simply grow longer.
-- Rollback: drop the new columns/indexes/triggers below and restore the previous function bodies from the
-- earlier migrations (20261111 / 20261127 / 20261202*).

-- 1. Vendor order prefix ----------------------------------------------------------------------------------------------
alter table public.vendor_profiles add column if not exists order_prefix text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vendor_profiles_order_prefix_format') then
    alter table public.vendor_profiles
      add constraint vendor_profiles_order_prefix_format check (order_prefix is null or order_prefix ~ '^[A-Z]{2}[0-9]{0,3}$');
  end if;
end $$;

create unique index if not exists vendor_profiles_order_prefix_key
  on public.vendor_profiles (order_prefix) where order_prefix is not null;

create or replace function public.rabta_allocate_vendor_order_prefix(p_user uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prefix text;
  v_name text;
  v_base text;
  v_n integer := 1;
  v_candidate text;
begin
  select order_prefix, business_name into v_prefix, v_name
  from public.vendor_profiles where user_id = p_user for update;
  if not found then
    raise exception 'Vendor profile not found.';
  end if;
  if v_prefix is not null then
    return v_prefix;
  end if;

  v_base := public.rabta_vendor_initials(v_name);
  perform pg_advisory_xact_lock(hashtext('rabta-vendor-order-prefix:' || v_base));
  loop
    v_candidate := case when v_n = 1 then v_base else v_base || v_n::text end;
    exit when not exists (select 1 from public.vendor_profiles where order_prefix = v_candidate);
    v_n := v_n + 1;
    if v_n > 999 then
      raise exception 'No vendor order prefix is available.';
    end if;
  end loop;

  perform set_config('rabta.allocating_prefix', '1', true);
  update public.vendor_profiles set order_prefix = v_candidate where user_id = p_user;
  perform set_config('rabta.allocating_prefix', '', true);
  return v_candidate;
end;
$$;

revoke all on function public.rabta_allocate_vendor_order_prefix(uuid) from public, anon, authenticated;
grant execute on function public.rabta_allocate_vendor_order_prefix(uuid) to service_role;

-- A vendor can never choose or change their own prefix; only the allocator above may set it, and only once.
create or replace function public.protect_vendor_order_prefix()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.order_prefix := null;
  elsif old.order_prefix is not null then
    new.order_prefix := old.order_prefix;
  elsif new.order_prefix is not null and coalesce(current_setting('rabta.allocating_prefix', true), '') <> '1' then
    new.order_prefix := null;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_vendor_order_prefix_trigger on public.vendor_profiles;
create trigger protect_vendor_order_prefix_trigger
  before insert or update on public.vendor_profiles
  for each row execute function public.protect_vendor_order_prefix();

-- 2. Vendor order number on every order ------------------------------------------------------------------------------
alter table public.delivery_orders add column if not exists vendor_order_number text;

create unique index if not exists delivery_orders_vendor_order_number_key
  on public.delivery_orders (vendor_order_number) where vendor_order_number is not null;

create or replace function public.assign_vendor_order_serial()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_next integer;
  v_prefix text;
begin
  if new.vendor_user_id is null then
    raise exception 'A delivery order needs a vendor.';
  end if;
  v_prefix := public.rabta_allocate_vendor_order_prefix(new.vendor_user_id);
  insert into public.vendor_order_counters as c (vendor_user_id, last_serial)
  values (new.vendor_user_id, 1)
  on conflict (vendor_user_id) do update set last_serial = c.last_serial + 1
  returning c.last_serial into v_next;
  new.vendor_serial := v_next;
  new.vendor_order_number := v_prefix || '-' || lpad(v_next::text, 5, '0');
  return new;
end;
$$;

create or replace function public.protect_vendor_order_serial()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if new.vendor_serial is distinct from old.vendor_serial then
    raise exception 'The vendor order serial cannot be changed.';
  end if;
  if old.vendor_order_number is not null and new.vendor_order_number is distinct from old.vendor_order_number then
    raise exception 'The vendor order number cannot be changed.';
  end if;
  return new;
end;
$$;

-- Backfill (no-op when there are no older orders). Existing RABTA numbers are left exactly as they are.
do $$
declare r record;
begin
  for r in select distinct vendor_user_id from public.delivery_orders
           where vendor_order_number is null and vendor_serial is not null loop
    perform public.rabta_allocate_vendor_order_prefix(r.vendor_user_id);
  end loop;
  update public.delivery_orders o
  set vendor_order_number = v.order_prefix || '-' || lpad(o.vendor_serial::text, 5, '0')
  from public.vendor_profiles v
  where v.user_id = o.vendor_user_id and o.vendor_order_number is null
    and o.vendor_serial is not null and v.order_prefix is not null;
end $$;

-- 3. RABTA reference format: RBT-00001 (5 digits) ---------------------------------------------------------------------
create or replace function public.assign_bulk_rbt_number()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  new.batch_number := 'RBT-' || lpad(nextval('public.delivery_order_number_seq')::text, 5, '0');
  return new;
end;
$$;

create or replace function public.prepare_vendor_delivery_order()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_account_status text;
  v_batch_number text;
begin
  new.vendor_user_id := auth.uid();

  select location_address, location_lat, location_lng, account_status
  into new.pickup_address, new.pickup_lat, new.pickup_lng, v_account_status
  from public.vendor_profiles
  where user_id = auth.uid();

  if v_account_status = 'suspended' then
    raise exception 'Your RABTA vendor account is suspended. Contact RABTA support.';
  end if;

  if new.pickup_address is null or trim(new.pickup_address) = '' then
    raise exception 'Save your business pickup address first.';
  end if;

  if new.batch_id is null then
    new.order_number := 'RBT-' || lpad(nextval('public.delivery_order_number_seq')::text, 5, '0');
  else
    select batch_number into v_batch_number from public.delivery_batches where id = new.batch_id;
    if v_batch_number is null then
      raise exception 'Delivery batch does not exist.';
    end if;
    new.order_number := v_batch_number;
  end if;

  new.status := 'pending';
  new.route_distance_km := null;
  new.estimated_duration_minutes := null;
  new.rabta_service_fee := null;
  new.confirmed_at := null;

  return new;
end;
$$;

-- 4. Vendor notifications use the vendor reference --------------------------------------------------------------------
create or replace function public.notify_vendor_order_status()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_label text; v_title text; v_body text;
begin
  if new.status is not distinct from old.status or new.vendor_user_id is null then
    return new;
  end if;
  v_label := coalesce(new.vendor_order_number, case when new.vendor_serial is not null then '#' || lpad(new.vendor_serial::text, 6, '0') else new.order_number end)
             || ' (' || new.order_number || ')';
  case new.status
    when 'confirmed' then v_title := 'Request confirmed'; v_body := 'Order ' || v_label || ' is confirmed and waiting for a rider.';
    when 'assigned' then v_title := 'A rider accepted your request'; v_body := 'Order ' || v_label || ' has a rider.';
    when 'picked_up' then v_title := 'Order picked up'; v_body := 'Order ' || v_label || ' is on its way to ' || coalesce(new.customer_name, 'your customer') || '.';
    when 'delivered' then v_title := 'Order delivered'; v_body := 'Order ' || v_label || ' was delivered to ' || coalesce(new.customer_name, 'your customer') || '.';
    when 'cancelled' then v_title := 'Order cancelled'; v_body := 'Order ' || v_label || ' was cancelled.';
    when 'returned' then v_title := 'Order returned'; v_body := 'Order ' || v_label || ' was returned to you.';
    else return new;
  end case;
  perform public.rabta_notify(new.vendor_user_id, 'order_' || new.status, v_title, v_body, 'orders', new.id,
    jsonb_build_object('order_number', new.order_number, 'vendor_serial', new.vendor_serial,
                       'vendor_order_number', new.vendor_order_number, 'status', new.status));
  return new;
end;
$$;

-- 5. Rider RPCs expose both references (additive fields only) ---------------------------------------------------------
create or replace function public.rider_available_tasks()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Please sign in.';
  end if;

  if not exists (select 1 from public.rider_profiles rp where rp.user_id = auth.uid()) then
    raise exception 'A rider profile is required.';
  end if;

  with singles as (
    select
      o.created_at as sort_date,
      jsonb_build_object(
        'task_type','single',
        'task_key',o.id,
        'order_id',o.id,
        'order_number',o.order_number,'vendor_serial',o.vendor_serial,'vendor_order_number',o.vendor_order_number,
        'vendor_number',(select v.vendor_number from public.vendor_profiles v where v.user_id = o.vendor_user_id),
        'vendor_name',(select v.business_name from public.vendor_profiles v where v.user_id = o.vendor_user_id),
        'pickup_address',o.pickup_address,
        'pickup_lat',o.pickup_lat,
        'pickup_lng',o.pickup_lng,
        'delivery_area',o.delivery_area,
        'delivery_block',o.delivery_block,
        'delivery_lat',o.delivery_lat,
        'delivery_lng',o.delivery_lng,
        'distance_km',o.route_distance_km,
        'eta_minutes',o.estimated_duration_minutes,
        'vendor_service_fee',o.rabta_service_fee,'rider_pay',o.rider_pay,
        'schedule_type',o.schedule_type,
        'scheduled_date',o.scheduled_date,
        'window_start',o.delivery_window_start,
        'window_end',o.delivery_window_end,
        'created_at',o.created_at
      ) as task_data
    from public.delivery_orders o
    where o.batch_id is null
      and o.status in ('pending','confirmed') and public.rabta_dispatch_allowed(o.payment_status)
  ),
  batches as (
    select
      min(o.created_at) as sort_date,
      jsonb_build_object(
        'task_type','batch',
        'task_key',o.batch_id,
        'batch_id',o.batch_id,
        'batch_number',b.batch_number,
        'vendor_number',(select v.vendor_number from public.vendor_profiles v where v.user_id = (array_agg(o.vendor_user_id))[1]),
        'vendor_name',(select v.business_name from public.vendor_profiles v where v.user_id = (array_agg(o.vendor_user_id))[1]),
        'pickup_address',min(o.pickup_address),
        'pickup_lat',min(o.pickup_lat),
        'pickup_lng',min(o.pickup_lng),
        'schedule_type',min(o.schedule_type),
        'scheduled_date',min(o.scheduled_date),
        'window_start',min(o.delivery_window_start),
        'window_end',min(o.delivery_window_end),
        'created_at',min(o.created_at),
        'orders',(
          select jsonb_agg(
            jsonb_build_object(
              'order_id',bo.id,
              'order_number',bo.order_number,'vendor_serial',bo.vendor_serial,'vendor_order_number',bo.vendor_order_number,
              'delivery_area',bo.delivery_area,
              'delivery_block',bo.delivery_block,
              'delivery_lat',bo.delivery_lat,
              'delivery_lng',bo.delivery_lng,
              'distance_km',bo.route_distance_km,
              'eta_minutes',bo.estimated_duration_minutes,
              'vendor_service_fee',bo.rabta_service_fee,'rider_pay',bo.rider_pay
            ) order by bo.created_at,bo.id
          )
          from public.delivery_orders bo
          where bo.batch_id = o.batch_id
        )
      ) as task_data
    from public.delivery_orders o
    join public.delivery_batches b on b.id = o.batch_id
    where o.status in ('pending','confirmed') and public.rabta_dispatch_allowed(o.payment_status)
    group by o.batch_id,b.batch_number
    having count(*) = (
      select count(*)
      from public.delivery_orders all_batch
      where all_batch.batch_id = o.batch_id
    )
  )
  select coalesce(jsonb_agg(feed.task_data order by feed.sort_date desc), '[]'::jsonb)
  into result
  from (
    select * from singles
    union all
    select * from batches
  ) feed;

  return result;
end;
$$;

create or replace function public.rider_task_details(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rider_id uuid := auth.uid();
  result jsonb;
  pickup_phase_complete boolean;
begin
  if rider_id is null then
    raise exception 'Please sign in.';
  end if;
  if not exists (
    select 1 from public.rider_tasks t
    where t.id = p_task_id and t.rider_user_id = rider_id
      and t.status in ('accepted', 'picked_up', 'in_progress', 'review_required')
  ) then
    raise exception 'Active task not found or access denied.';
  end if;
  select not exists (
    select 1 from public.rider_task_orders rto
    where rto.task_id = p_task_id
      and rto.stop_status not in ('picked_up', 'delivered', 'failed', 'returned', 'skipped')
  ) into pickup_phase_complete;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', rto.id,
    'order_id', o.id,
    'stop_sequence', rto.stop_sequence,
    'stop_status', rto.stop_status,
    'order', jsonb_build_object(
      'order_number', o.order_number,
      'vendor_serial', o.vendor_serial,
      'vendor_order_number', o.vendor_order_number,
      'customer_name', case when pickup_phase_complete and rto.stop_status in ('picked_up', 'delivered', 'failed', 'returned') then o.customer_name else null end,
      'delivery_address', case when pickup_phase_complete and rto.stop_status in ('picked_up', 'delivered', 'failed', 'returned') then o.delivery_address else null end,
      'delivery_lat', case when pickup_phase_complete and rto.stop_status in ('picked_up', 'delivered', 'failed', 'returned') then o.delivery_lat else null end,
      'delivery_lng', case when pickup_phase_complete and rto.stop_status in ('picked_up', 'delivered', 'failed', 'returned') then o.delivery_lng else null end
    )
  ) order by rto.stop_sequence), '[]'::jsonb)
  into result
  from public.rider_task_orders rto
  join public.delivery_orders o on o.id = rto.order_id and o.rider_task_id = p_task_id
  where rto.task_id = p_task_id;
  return result;
end;
$$;

create or replace function public.rider_task_history(p_limit integer default 50)
returns table(task_id uuid, task_type text, status text, accepted_at timestamp with time zone, finished_at timestamp with time zone,
              stops integer, vendor_name text, vendor_number text, label text, amount numeric, payout_status text, orders jsonb)
language sql
stable security definer
set search_path = ''
as $$
  select t.id, t.task_type, t.status, t.accepted_at,
         coalesce(t.delivered_at, t.returned_at, t.cancelled_at, t.updated_at),
         (select count(*)::integer from public.rider_task_orders x where x.task_id = t.id),
         (select v.business_name from public.rider_task_orders x
            join public.delivery_orders o on o.id = x.order_id
            join public.vendor_profiles v on v.user_id = o.vendor_user_id where x.task_id = t.id limit 1),
         (select v.vendor_number from public.rider_task_orders x
            join public.delivery_orders o on o.id = x.order_id
            join public.vendor_profiles v on v.user_id = o.vendor_user_id where x.task_id = t.id limit 1),
         case when t.task_type = 'batch'
              then (select b.batch_number from public.delivery_batches b where b.id = t.batch_id)
              else (select o.order_number from public.rider_task_orders x
                      join public.delivery_orders o on o.id = x.order_id where x.task_id = t.id limit 1) end,
         coalesce((select sum(e.amount) from public.rider_earnings e where e.task_id = t.id), 0),
         case when exists (select 1 from public.rider_earnings e where e.task_id = t.id and e.status in ('unpaid', 'batched')) then 'pending'
              when exists (select 1 from public.rider_earnings e where e.task_id = t.id) then 'paid'
              else 'none' end,
         coalesce((select jsonb_agg(jsonb_build_object(
                     'serial', coalesce(o.vendor_order_number, case when o.vendor_serial is not null then '#' || lpad(o.vendor_serial::text, 6, '0') else o.order_number end),
                     'vendor_order_number', o.vendor_order_number,
                     'rbt', o.order_number,
                     'status', x.stop_status) order by x.stop_sequence)
                   from public.rider_task_orders x
                   join public.delivery_orders o on o.id = x.order_id
                   where x.task_id = t.id), '[]'::jsonb)
  from public.rider_tasks t
  where t.rider_user_id = auth.uid()
  order by (t.status in ('accepted', 'picked_up', 'in_progress')) desc,
           coalesce(t.delivered_at, t.returned_at, t.cancelled_at, t.updated_at) desc nulls last
  limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;

-- Return type gains a column, so these two are recreated with the same grants as before.
drop function if exists public.rider_my_earnings(integer);
create function public.rider_my_earnings(p_limit integer default 50)
returns table(id uuid, amount numeric, status text, created_at timestamp with time zone, order_number text,
              vendor_serial integer, vendor_name text, vendor_order_number text)
language sql
stable security definer
set search_path = ''
as $$
  select e.id, e.amount, e.status, e.created_at, o.order_number, o.vendor_serial,
         (select v.business_name from public.vendor_profiles v where v.user_id = o.vendor_user_id),
         o.vendor_order_number
  from public.rider_earnings e
  left join public.delivery_orders o on o.id = e.order_id
  where e.rider_user_id = auth.uid()
  order by e.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;
revoke all on function public.rider_my_earnings(integer) from public, anon;
grant execute on function public.rider_my_earnings(integer) to authenticated, service_role;

-- 6. Admin / Customer Care: both references, searchable ---------------------------------------------------------------
drop function if exists public.rabta_admin_list_operations(text, integer);
create function public.rabta_admin_list_operations(p_status text default null, p_limit integer default 100)
returns table(order_id uuid, order_number text, status text, created_at timestamp with time zone, scheduled_date date,
              customer_name text, delivery_address text, vendor_name text, vendor_number text, route_distance_km numeric,
              estimated_duration_minutes integer, rider_name text, rider_status text,
              vendor_order_number text, is_bulk boolean)
language plpgsql
stable security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('orders.view') then
    raise exception 'Permission denied';
  end if;

  return query
  select
    o.id, o.order_number, o.status, o.created_at, o.scheduled_date, o.customer_name, o.delivery_address,
    v.business_name, v.vendor_number, o.route_distance_km, o.estimated_duration_minutes,
    coalesce(rp.full_name, 'Unassigned')::text, rt.status,
    o.vendor_order_number, (o.batch_id is not null)
  from public.delivery_orders o
  join public.vendor_profiles v on v.user_id = o.vendor_user_id
  left join public.rider_tasks rt on rt.id = o.rider_task_id
  left join public.rider_profiles rp on rp.user_id = rt.rider_user_id
  where p_status is null or o.status = p_status
  order by o.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 250));
end;
$$;
revoke all on function public.rabta_admin_list_operations(text, integer) from public, anon;
grant execute on function public.rabta_admin_list_operations(text, integer) to authenticated, service_role;

create or replace function public.rabta_admin_search_orders(p_query text, p_limit integer default 50)
returns table(order_id uuid, order_number text, vendor_order_number text, is_bulk boolean, status text,
              created_at timestamp with time zone, customer_name text, vendor_name text, rider_name text)
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_q text := upper(trim(coalesce(p_query, '')));
begin
  if not public.rabta_admin_has_permission('orders.view') then
    raise exception 'Permission denied';
  end if;
  if length(v_q) < 2 then
    raise exception 'Enter at least 2 characters to search.';
  end if;
  v_q := replace(replace(v_q, '\', ''), '%', '');

  return query
  select o.id, o.order_number, o.vendor_order_number, (o.batch_id is not null), o.status, o.created_at,
         o.customer_name, v.business_name, coalesce(rp.full_name, 'Unassigned')::text
  from public.delivery_orders o
  join public.vendor_profiles v on v.user_id = o.vendor_user_id
  left join public.rider_tasks rt on rt.id = o.rider_task_id
  left join public.rider_profiles rp on rp.user_id = rt.rider_user_id
  where upper(o.order_number) like '%' || v_q || '%'
     or upper(coalesce(o.vendor_order_number, '')) like '%' || v_q || '%'
  order by o.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;
revoke all on function public.rabta_admin_search_orders(text, integer) from public, anon;
grant execute on function public.rabta_admin_search_orders(text, integer) to authenticated, service_role;

-- 7. Immutability must cover the vendor order number as well as the serial.
drop trigger if exists protect_vendor_order_serial_trigger on public.delivery_orders;
create trigger protect_vendor_order_serial_trigger
  before update of vendor_serial, vendor_order_number on public.delivery_orders
  for each row execute function public.protect_vendor_order_serial();
