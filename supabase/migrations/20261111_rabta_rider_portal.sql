-- RABTA RIDER PORTAL
-- Apply this migration in Supabase SQL Editor.
-- Never put a Supabase service-role key in the browser.

begin;

-- Extend rider profiles. Verification remains administrator-controlled.
alter table public.rider_profiles
  add column if not exists civil_id_number text,
  add column if not exists civil_id_front_path text,
  add column if not exists civil_id_back_path text,
  add column if not exists profile_photo_path text,
  add column if not exists vehicle_type text,
  add column if not exists vehicle_registration text,
  add column if not exists payout_method text,
  add column if not exists payout_account text,
  add column if not exists whatsapp_change_pending text;

-- Delivery task: one single order OR one complete batch.
create table if not exists public.rider_tasks (
  id uuid primary key default gen_random_uuid(),
  rider_user_id uuid not null references auth.users(id) on delete restrict,
  task_type text not null check (task_type in ('single','batch')),
  batch_id uuid references public.delivery_batches(id),
  status text not null default 'accepted'
    check (status in (
      'accepted','picked_up','in_progress',
      'delivered','returned','cancelled'
    )),
  accepted_at timestamptz not null default now(),
  history_date date not null default
    (now() at time zone 'Asia/Kuwait')::date,
  picked_up_at timestamptz,
  delivered_at timestamptz,
  returned_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The database, not the interface, enforces one active task per rider.
create unique index if not exists rider_one_active_task_per_rider
on public.rider_tasks(rider_user_id)
where status in ('accepted','picked_up','in_progress');

create index if not exists rider_tasks_history_idx
on public.rider_tasks(rider_user_id, history_date desc);

-- Individual orders retain their original order numbers.
create table if not exists public.rider_task_orders (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.rider_tasks(id) on delete cascade,
  order_id uuid not null references public.delivery_orders(id) on delete restrict,
  stop_sequence integer not null default 1,
  stop_status text not null default 'pending'
    check (stop_status in ('pending','delivered','failed','returned')),
  completed_at timestamptz,
  unique(task_id, order_id),
  unique(task_id, stop_sequence)
);

create index if not exists rider_task_orders_task_idx
on public.rider_task_orders(task_id);

-- Timeline for accepted, pickup, delivery, return and cancellation events.
create table if not exists public.rider_task_events (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.rider_tasks(id) on delete cascade,
  rider_user_id uuid not null references auth.users(id) on delete restrict,
  event_type text not null,
  event_note text,
  created_at timestamptz not null default now()
);

create index if not exists rider_task_events_task_idx
on public.rider_task_events(task_id, created_at);

-- Add timestamps and task link without changing existing order numbers.
alter table public.delivery_orders
  add column if not exists rider_task_id uuid
    references public.rider_tasks(id),
  add column if not exists picked_up_at timestamptz,
  add column if not exists delivered_at timestamptz,
  add column if not exists returned_at timestamptz;

-- Expand order status values to support rider workflow.
alter table public.delivery_orders
  drop constraint if exists delivery_orders_status_check;

alter table public.delivery_orders
  add constraint delivery_orders_status_check
  check (status in (
    'pending','confirmed','assigned','picked_up','in_transit',
    'delivered','returned','cancelled'
  ));

-- RLS
alter table public.rider_tasks enable row level security;
alter table public.rider_task_orders enable row level security;
alter table public.rider_task_events enable row level security;

drop policy if exists "Riders view own tasks" on public.rider_tasks;
create policy "Riders view own tasks"
on public.rider_tasks for select to authenticated
using (rider_user_id = (select auth.uid()));

drop policy if exists "Riders view own task orders" on public.rider_task_orders;
create policy "Riders view own task orders"
on public.rider_task_orders for select to authenticated
using (
  exists (
    select 1 from public.rider_tasks t
    where t.id = task_id and t.rider_user_id = (select auth.uid())
  )
);

drop policy if exists "Riders view own task events" on public.rider_task_events;
create policy "Riders view own task events"
on public.rider_task_events for select to authenticated
using (rider_user_id = (select auth.uid()));

-- Do not allow riders to write task assignments or event records directly.
revoke insert, update, delete on public.rider_tasks from authenticated;
revoke insert, update, delete on public.rider_task_orders from authenticated;
revoke insert, update, delete on public.rider_task_events from authenticated;

-- Return available orders grouped into individual tasks.
-- Customer mobile numbers are deliberately excluded from the public feed.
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

  select coalesce(jsonb_agg(x.task_data order by x.created_at desc), '[]'::jsonb)
  into result
  from (
    select
      min(o.created_at) as created_at,
      case
        when o.batch_id is null then
          jsonb_build_object(
            'task_type','single',
            'task_key',o.id,
            'order_id',o.id,
            'order_number',o.order_number,
            'batch_id',null,
            'batch_number',null,
            'customer_name',o.customer_name,
            'pickup_address',o.pickup_address,
            'pickup_lat',o.pickup_lat,
            'pickup_lng',o.pickup_lng,
            'delivery_address',o.delivery_address,
            'delivery_lat',o.delivery_lat,
            'delivery_lng',o.delivery_lng,
            'distance_km',o.route_distance_km,
            'eta_minutes',o.estimated_duration_minutes,
            'service_fee',o.rabta_service_fee,
            'schedule_type',o.schedule_type,
            'scheduled_date',o.scheduled_date,
            'window_start',o.delivery_window_start,
            'window_end',o.delivery_window_end,
            'created_at',o.created_at
          )
        else
          jsonb_build_object(
            'task_type','batch',
            'task_key',o.batch_id,
            'batch_id',o.batch_id,
            'batch_number',b.batch_number,
            'pickup_address',min(o.pickup_address),
            'pickup_lat',min(o.pickup_lat),
            'pickup_lng',min(o.pickup_lng),
            'schedule_type',min(o.schedule_type),
            'scheduled_date',min(o.scheduled_date),
            'window_start',min(o.delivery_window_start),
            'window_end',min(o.delivery_window_end),
            'created_at',min(o.created_at),
            'orders',(
              select jsonb_agg(jsonb_build_object(
                'order_id',bo.id,
                'order_number',bo.order_number,
                'customer_name',bo.customer_name,
                'delivery_address',bo.delivery_address,
                'delivery_lat',bo.delivery_lat,
                'delivery_lng',bo.delivery_lng,
                'distance_km',bo.route_distance_km,
                'eta_minutes',bo.estimated_duration_minutes,
                'service_fee',bo.rabta_service_fee
              ) order by bo.created_at)
              from public.delivery_orders bo
              where bo.batch_id = o.batch_id and bo.status in ('pending','confirmed')
            )
          )
      end as task_data
    from public.delivery_orders o
    left join public.delivery_batches b on b.id = o.batch_id
    where o.status in ('pending','confirmed')
    group by o.id, o.batch_id, o.order_number, o.customer_name,
      o.pickup_address, o.pickup_lat, o.pickup_lng,
      o.delivery_address, o.delivery_lat, o.delivery_lng,
      o.route_distance_km, o.estimated_duration_minutes,
      o.rabta_service_fee, o.schedule_type, o.scheduled_date,
      o.delivery_window_start, o.delivery_window_end, o.created_at,
      b.batch_number
  ) x;

  return result;
end;
$$;

-- Atomically accept a single order or its entire batch.
create or replace function public.rider_accept_task(p_order_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  rider_id uuid := auth.uid();
  selected_order public.delivery_orders%rowtype;
  new_task_id uuid;
  batch_order record;
  sequence_no integer := 0;
  total_orders integer;
begin
  if rider_id is null then
    raise exception 'Please sign in.';
  end if;

  if not exists (
    select 1 from public.rider_profiles rp
    where rp.user_id = rider_id
      and rp.verification_status = 'approved'
  ) then
    raise exception 'Your rider account must be approved before accepting tasks.';
  end if;

  select * into selected_order
  from public.delivery_orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'This delivery is no longer available.';
  end if;

  if selected_order.status not in ('pending','confirmed') then
    raise exception 'This delivery is no longer available.';
  end if;

  if selected_order.batch_id is not null then
    perform 1
    from public.delivery_orders
    where batch_id = selected_order.batch_id
    order by id
    for update;

    select count(*) into total_orders
    from public.delivery_orders
    where batch_id = selected_order.batch_id
      and status in ('pending','confirmed');

    if total_orders < 2 or total_orders > 7 then
      raise exception 'This batch is not available.';
    end if;

    if total_orders <> (
      select count(*) from public.delivery_orders
      where batch_id = selected_order.batch_id
    ) then
      raise exception 'A delivery in this batch is no longer available.';
    end if;
  else
    total_orders := 1;
  end if;

  -- Unique partial index prevents a second active task.
  insert into public.rider_tasks(rider_user_id, task_type, batch_id)
  values (
    rider_id,
    case when selected_order.batch_id is null then 'single' else 'batch' end,
    selected_order.batch_id
  )
  returning id into new_task_id;

  if selected_order.batch_id is null then
    insert into public.rider_task_orders(task_id, order_id, stop_sequence)
    values (new_task_id, selected_order.id, 1);

    update public.delivery_orders
    set status = 'assigned',
        rider_task_id = new_task_id,
        accepted_at = now(),
        history_date = (now() at time zone 'Asia/Kuwait')::date,
        updated_at = now()
    where id = selected_order.id;
  else
    for batch_order in
      select id
      from public.delivery_orders
      where batch_id = selected_order.batch_id
      order by created_at, id
    loop
      sequence_no := sequence_no + 1;
      insert into public.rider_task_orders(task_id, order_id, stop_sequence)
      values (new_task_id, batch_order.id, sequence_no);

      update public.delivery_orders
      set status = 'assigned',
          rider_task_id = new_task_id,
          accepted_at = now(),
          history_date = (now() at time zone 'Asia/Kuwait')::date,
          updated_at = now()
      where id = batch_order.id;
    end loop;
  end if;

  insert into public.rider_task_events(task_id,rider_user_id,event_type)
  values (new_task_id,rider_id,'accepted');

  return new_task_id;
end;
$$;

-- Update task status through a controlled RPC.
create or replace function public.rider_update_task(
  p_task_id uuid,
  p_action text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rider_id uuid := auth.uid();
  current_task public.rider_tasks%rowtype;
  next_status text;
begin
  if rider_id is null then raise exception 'Please sign in.'; end if;

  select * into current_task
  from public.rider_tasks
  where id = p_task_id and rider_user_id = rider_id
  for update;

  if not found then raise exception 'Task not found.'; end if;

  if p_action = 'pickup' and current_task.status = 'accepted' then
    next_status := 'picked_up';
    update public.rider_tasks set status=next_status,picked_up_at=now(),updated_at=now()
    where id=p_task_id;
    update public.delivery_orders set status='picked_up',picked_up_at=now(),updated_at=now()
    where rider_task_id=p_task_id;
  elsif p_action = 'start_delivery' and current_task.status = 'picked_up' then
    next_status := 'in_progress';
    update public.rider_tasks set status=next_status,updated_at=now()
    where id=p_task_id;
    update public.delivery_orders set status='in_transit',updated_at=now()
    where rider_task_id=p_task_id;
  elsif p_action = 'complete' and current_task.status in ('picked_up','in_progress') then
    next_status := 'delivered';
    update public.rider_tasks set status=next_status,delivered_at=now(),updated_at=now()
    where id=p_task_id;
    update public.delivery_orders set status='delivered',delivered_at=now(),updated_at=now()
    where rider_task_id=p_task_id;
    update public.rider_task_orders set stop_status='delivered',completed_at=now()
    where task_id=p_task_id;
  elsif p_action = 'cancel' and current_task.status = 'accepted' then
    next_status := 'cancelled';
    update public.rider_tasks
    set status=next_status,cancelled_at=now(),
        cancellation_reason=left(coalesce(p_reason,''),500),updated_at=now()
    where id=p_task_id;
    update public.delivery_orders
    set status='pending',rider_task_id=null,accepted_at=null,history_date=null,updated_at=now()
    where rider_task_id=p_task_id;
  elsif p_action = 'return' and current_task.status in ('picked_up','in_progress') then
    next_status := 'returned';
    update public.rider_tasks set status=next_status,returned_at=now(),updated_at=now()
    where id=p_task_id;
    update public.delivery_orders set status='returned',returned_at=now(),updated_at=now()
    where rider_task_id=p_task_id;
  else
    raise exception 'This action is not allowed for the current task status.';
  end if;

  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values (p_task_id,rider_id,p_action,left(coalesce(p_reason,''),500));
end;
$$;

revoke all on function public.rider_available_tasks() from public;
revoke all on function public.rider_accept_task(uuid) from public;
revoke all on function public.rider_update_task(uuid,text,text) from public;

grant execute on function public.rider_available_tasks() to authenticated;
grant execute on function public.rider_accept_task(uuid) to authenticated;
grant execute on function public.rider_update_task(uuid,text,text) to authenticated;

commit;

-- =========================================================
-- RABTA RIDER PORTAL: CORRECTED BATCH FEED AND STOP FLOW
-- =========================================================

-- Replace the feed so each batch is returned exactly once.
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

  with singles as (
    select
      o.created_at as sort_date,
      jsonb_build_object(
        'task_type','single',
        'task_key',o.id,
        'order_id',o.id,
        'order_number',o.order_number,
        'pickup_address',o.pickup_address,
        'pickup_lat',o.pickup_lat,
        'pickup_lng',o.pickup_lng,
        'customer_name',o.customer_name,
        'delivery_address',o.delivery_address,
        'delivery_lat',o.delivery_lat,
        'delivery_lng',o.delivery_lng,
        'distance_km',o.route_distance_km,
        'eta_minutes',o.estimated_duration_minutes,
        'service_fee',o.rabta_service_fee,
        'schedule_type',o.schedule_type,
        'scheduled_date',o.scheduled_date,
        'window_start',o.delivery_window_start,
        'window_end',o.delivery_window_end,
        'created_at',o.created_at
      ) as task_data
    from public.delivery_orders o
    where o.batch_id is null
      and o.status in ('pending','confirmed')
  ),
  batches as (
    select
      min(o.created_at) as sort_date,
      jsonb_build_object(
        'task_type','batch',
        'task_key',o.batch_id,
        'batch_id',o.batch_id,
        'batch_number',b.batch_number,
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
              'order_number',bo.order_number,
              'customer_name',bo.customer_name,
              'delivery_address',bo.delivery_address,
              'delivery_lat',bo.delivery_lat,
              'delivery_lng',bo.delivery_lng,
              'distance_km',bo.route_distance_km,
              'eta_minutes',bo.estimated_duration_minutes,
              'service_fee',bo.rabta_service_fee
            ) order by bo.created_at,bo.id
          )
          from public.delivery_orders bo
          where bo.batch_id=o.batch_id
        )
      ) as task_data
    from public.delivery_orders o
    join public.delivery_batches b on b.id=o.batch_id
    where o.status in ('pending','confirmed')
    group by o.batch_id,b.batch_number
    having count(*) = (
      select count(*)
      from public.delivery_orders all_batch
      where all_batch.batch_id=o.batch_id
    )
  )
  select coalesce(
    jsonb_agg(feed.task_data order by feed.sort_date desc),
    '[]'::jsonb
  )
  into result
  from (
    select * from singles
    union all
    select * from batches
  ) feed;

  return result;
end;
$$;

-- Acceptance now accepts an optional ordered list of batch order IDs.
-- The server verifies that the list contains exactly the batch deliveries.
drop function if exists public.rider_accept_task(uuid);

create or replace function public.rider_accept_task(
  p_order_id uuid,
  p_order_sequence uuid[] default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  rider_id uuid := auth.uid();
  selected_order public.delivery_orders%rowtype;
  new_task_id uuid;
  batch_order_id uuid;
  sequence_no integer := 0;
  total_orders integer;
  supplied_count integer;
begin
  if rider_id is null then
    raise exception 'Please sign in.';
  end if;

  if not exists (
    select 1
    from public.rider_profiles rp
    where rp.user_id=rider_id
      and rp.verification_status='approved'
  ) then
    raise exception 'Your rider account must be approved before accepting tasks.';
  end if;

  select * into selected_order
  from public.delivery_orders
  where id=p_order_id
  for update;

  if not found or selected_order.status not in ('pending','confirmed') then
    raise exception 'This delivery is no longer available.';
  end if;

  if selected_order.batch_id is null then
    if p_order_sequence is not null
       and (cardinality(p_order_sequence) <> 1
            or p_order_sequence[1] <> selected_order.id) then
      raise exception 'Invalid delivery sequence.';
    end if;
    total_orders := 1;
  else
    perform 1
    from public.delivery_orders
    where batch_id=selected_order.batch_id
    order by id
    for update;

    select count(*) into total_orders
    from public.delivery_orders
    where batch_id=selected_order.batch_id
      and status in ('pending','confirmed');

    if total_orders < 2 or total_orders > 7
       or total_orders <> (
         select count(*) from public.delivery_orders
         where batch_id=selected_order.batch_id
       ) then
      raise exception 'This batch is no longer fully available.';
    end if;

    if p_order_sequence is null then
      raise exception 'A route sequence is required for a bulk batch.';
    end if;

    supplied_count := cardinality(p_order_sequence);

    if supplied_count <> total_orders
       or (
         select count(distinct item_id)
         from unnest(p_order_sequence) as item_id
       ) <> total_orders
       or exists (
         select 1
         from unnest(p_order_sequence) as supplied(item_id)
         where not exists (
           select 1 from public.delivery_orders actual
           where actual.id=supplied.item_id
             and actual.batch_id=selected_order.batch_id
         )
       ) then
      raise exception 'The route sequence does not match this batch.';
    end if;
  end if;

  insert into public.rider_tasks(rider_user_id,task_type,batch_id)
  values (
    rider_id,
    case when selected_order.batch_id is null then 'single' else 'batch' end,
    selected_order.batch_id
  )
  returning id into new_task_id;

  if selected_order.batch_id is null then
    insert into public.rider_task_orders(task_id,order_id,stop_sequence)
    values (new_task_id,selected_order.id,1);
  else
    foreach batch_order_id in array p_order_sequence
    loop
      sequence_no := sequence_no+1;
      insert into public.rider_task_orders(task_id,order_id,stop_sequence)
      values (new_task_id,batch_order_id,sequence_no);
    end loop;
  end if;

  update public.delivery_orders
  set status='assigned',
      rider_task_id=new_task_id,
      accepted_at=now(),
      history_date=(now() at time zone 'Asia/Kuwait')::date,
      updated_at=now()
  where id in (
    select rto.order_id
    from public.rider_task_orders rto
    where rto.task_id=new_task_id
  );

  insert into public.rider_task_events(task_id,rider_user_id,event_type)
  values (new_task_id,rider_id,'accepted');

  return new_task_id;
end;
$$;

-- Complete one destination at a time.
create or replace function public.rider_complete_stop(
  p_task_id uuid,
  p_order_id uuid,
  p_result text default 'delivered',
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rider_id uuid := auth.uid();
  task_record public.rider_tasks%rowtype;
  remaining integer;
begin
  if rider_id is null then
    raise exception 'Please sign in.';
  end if;

  if p_result not in ('delivered','failed','returned') then
    raise exception 'Invalid stop result.';
  end if;

  select * into task_record
  from public.rider_tasks
  where id=p_task_id and rider_user_id=rider_id
  for update;

  if not found or task_record.status not in ('picked_up','in_progress') then
    raise exception 'This task cannot be updated.';
  end if;

  update public.rider_task_orders
  set stop_status=p_result,
      completed_at=now()
  where task_id=p_task_id
    and order_id=p_order_id
    and stop_status='pending';

  if not found then
    raise exception 'This stop is not pending.';
  end if;

  update public.delivery_orders
  set status=case
      when p_result='delivered' then 'delivered'
      when p_result='returned' then 'returned'
      else 'in_transit'
    end,
    delivered_at=case when p_result='delivered' then now() else delivered_at end,
    returned_at=case when p_result='returned' then now() else returned_at end,
    updated_at=now()
  where id=p_order_id
    and rider_task_id=p_task_id;

  insert into public.rider_task_events(
    task_id,rider_user_id,event_type,event_note
  )
  values (
    p_task_id,rider_id,'stop_'||p_result,left(coalesce(p_note,''),500)
  );

  select count(*) into remaining
  from public.rider_task_orders
  where task_id=p_task_id and stop_status='pending';

  if remaining=0 and not exists (
    select 1 from public.rider_task_orders
    where task_id=p_task_id and stop_status<>'delivered'
  ) then
    update public.rider_tasks
    set status='delivered',delivered_at=now(),updated_at=now()
    where id=p_task_id;

    insert into public.rider_task_events(task_id,rider_user_id,event_type)
    values (p_task_id,rider_id,'delivered');
  else
    update public.rider_tasks
    set status='in_progress',updated_at=now()
    where id=p_task_id;
  end if;

  return jsonb_build_object(
    'remaining_stops',remaining,
    'task_completed',remaining=0
  );
end;
$$;

revoke all on function public.rider_accept_task(uuid,uuid[]) from public;
revoke all on function public.rider_complete_stop(uuid,uuid,text,text) from public;

grant execute on function public.rider_accept_task(uuid,uuid[]) to authenticated;
grant execute on function public.rider_complete_stop(uuid,uuid,text,text) to authenticated;
