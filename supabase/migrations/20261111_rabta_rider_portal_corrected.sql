-- RABTA RIDER PORTAL - CONSOLIDATED BACKEND FOUNDATION
-- Review this file before applying it in Supabase SQL Editor.
-- Does not replace vendor functions or expose the service-role key.

begin;

-- 1. Rider profile fields.
-- Existing rider_profiles RLS and verification-protection trigger remain in place.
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

-- 2. Rider task: one single order or one complete batch.
create table if not exists public.rider_tasks (
  id uuid primary key default gen_random_uuid(),
  rider_user_id uuid not null references auth.users(id) on delete restrict,
  task_type text not null check (task_type in ('single','batch')),
  batch_id uuid references public.delivery_batches(id),
  status text not null default 'accepted'
    check (status in (
      'accepted','picked_up','in_progress',
      'delivered','returned','cancelled','review_required'
    )),
  accepted_at timestamptz not null default now(),
  history_date date not null default
    ((now() at time zone 'Asia/Kuwait')::date),
  picked_up_at timestamptz,
  delivered_at timestamptz,
  returned_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A rider cannot have two active tasks.
drop index if exists public.rider_one_active_task_per_rider;

create unique index rider_one_active_task_per_rider
on public.rider_tasks(rider_user_id)
where status in ('accepted','picked_up','in_progress','review_required');

create index if not exists rider_tasks_history_idx
on public.rider_tasks(rider_user_id,history_date desc);

-- 3. Individual deliveries belonging to a task.
create table if not exists public.rider_task_orders (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.rider_tasks(id) on delete cascade,
  order_id uuid not null references public.delivery_orders(id) on delete restrict,
  stop_sequence integer not null check (stop_sequence between 1 and 7),
  stop_status text not null default 'pending'
    check (stop_status in ('pending','delivered','failed','returned')),
  completed_at timestamptz,
  unique(task_id,order_id),
  unique(task_id,stop_sequence)
);

create index if not exists rider_task_orders_task_idx
on public.rider_task_orders(task_id);

-- 4. Task event timeline.
create table if not exists public.rider_task_events (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.rider_tasks(id) on delete cascade,
  rider_user_id uuid not null references auth.users(id) on delete restrict,
  event_type text not null,
  event_note text,
  created_at timestamptz not null default now()
);

create index if not exists rider_task_events_task_idx
on public.rider_task_events(task_id,created_at);

-- 5. Reassignment requests. Administrator decisions will be handled
-- through a separate authorised admin workflow.
create table if not exists public.rider_reassignment_requests (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.rider_tasks(id) on delete restrict,
  rider_user_id uuid not null references auth.users(id) on delete restrict,
  reason text not null,
  status text not null default 'pending_review'
    check (status in ('pending_review','approved','rejected','reassigned')),
  admin_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique(task_id)
);

-- 6. Link existing delivery orders to rider tasks.
alter table public.delivery_orders
  add column if not exists rider_task_id uuid
    references public.rider_tasks(id),
  add column if not exists picked_up_at timestamptz,
  add column if not exists delivered_at timestamptz,
  add column if not exists returned_at timestamptz;

-- Preserve existing statuses and add returned.
alter table public.delivery_orders
  drop constraint if exists delivery_orders_status_check;

alter table public.delivery_orders
  add constraint delivery_orders_status_check
  check (status in (
    'pending','confirmed','assigned','picked_up','in_transit',
    'delivered','returned','cancelled'
  ));

-- 7. Row-level security.
alter table public.rider_tasks enable row level security;
alter table public.rider_task_orders enable row level security;
alter table public.rider_task_events enable row level security;
alter table public.rider_reassignment_requests enable row level security;

drop policy if exists "Riders view own tasks" on public.rider_tasks;
create policy "Riders view own tasks"
on public.rider_tasks for select to authenticated
using (rider_user_id = (select auth.uid()));

drop policy if exists "Riders view own task orders" on public.rider_task_orders;
create policy "Riders view own task orders"
on public.rider_task_orders for select to authenticated
using (
  exists (
    select 1
    from public.rider_tasks t
    where t.id = task_id
      and t.rider_user_id = (select auth.uid())
  )
);

drop policy if exists "Riders view own task events" on public.rider_task_events;
create policy "Riders view own task events"
on public.rider_task_events for select to authenticated
using (rider_user_id = (select auth.uid()));

drop policy if exists "Riders view own reassignment requests"
on public.rider_reassignment_requests;
create policy "Riders view own reassignment requests"
on public.rider_reassignment_requests for select to authenticated
using (rider_user_id = (select auth.uid()));

-- Riders cannot directly create or alter task assignments, task stops,
-- event records, or administrator decisions.
revoke all on public.rider_tasks from anon, authenticated;
revoke all on public.rider_task_orders from anon, authenticated;
revoke all on public.rider_task_events from anon, authenticated;
revoke all on public.rider_reassignment_requests from anon, authenticated;

grant select on public.rider_tasks to authenticated;
grant select on public.rider_task_orders to authenticated;
grant select on public.rider_task_events to authenticated;
grant select on public.rider_reassignment_requests to authenticated;

-- 8. Available task feed.
-- Only registered riders can call it.
-- Customer mobile numbers are not included in the public feed.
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

  if not exists (
    select 1 from public.rider_profiles rp
    where rp.user_id = auth.uid()
  ) then
    raise exception 'A rider profile is required.';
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
        'delivery_area',o.delivery_area,
        'delivery_block',o.delivery_block,
        'delivery_lat',o.delivery_lat,
        'delivery_lng',o.delivery_lng,
        'distance_km',o.route_distance_km,
        'eta_minutes',o.estimated_duration_minutes,
        'vendor_service_fee',o.rabta_service_fee,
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
              'delivery_area',bo.delivery_area,
              'delivery_block',bo.delivery_block,
              'delivery_lat',bo.delivery_lat,
              'delivery_lng',bo.delivery_lng,
              'distance_km',bo.route_distance_km,
              'eta_minutes',bo.estimated_duration_minutes,
              'vendor_service_fee',bo.rabta_service_fee
            ) order by bo.created_at,bo.id
          )
          from public.delivery_orders bo
          where bo.batch_id = o.batch_id
        )
      ) as task_data
    from public.delivery_orders o
    join public.delivery_batches b on b.id = o.batch_id
    where o.status in ('pending','confirmed')
    group by o.batch_id,b.batch_number
    having count(*) = (
      select count(*)
      from public.delivery_orders all_batch
      where all_batch.batch_id = o.batch_id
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

-- 9. Atomically accept a single order or an entire batch.
-- The batch stop sequence is supplied by the app and validated here.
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
  selected_batch_id uuid;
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
    where rp.user_id = rider_id
      and rp.verification_status = 'approved'
  ) then
    raise exception 'Your rider account must be approved before accepting tasks.';
  end if;

  -- Read the batch identifier without taking a row lock.
  select batch_id into selected_batch_id
  from public.delivery_orders
  where id = p_order_id;

  if not found then
    raise exception 'This delivery is no longer available.';
  end if;

  if selected_batch_id is null then
    -- A single delivery needs only its own row lock.
    select * into selected_order
    from public.delivery_orders
    where id = p_order_id
    for update;
  else
    -- Lock every batch delivery in the same deterministic order.
    perform 1
    from public.delivery_orders
    where batch_id = selected_batch_id
    order by id
    for update;

    -- Re-read the selected delivery after acquiring the batch locks.
    select * into selected_order
    from public.delivery_orders
    where id = p_order_id
      and batch_id = selected_batch_id;
  end if;

  if not found or selected_order.status not in ('pending','confirmed') then
    raise exception 'This delivery is no longer available.';
  end if;

  if selected_order.batch_id is null then
    if p_order_sequence is not null
       and (
         cardinality(p_order_sequence) <> 1
         or p_order_sequence[1] <> selected_order.id
       ) then
      raise exception 'Invalid delivery sequence.';
    end if;

    total_orders := 1;
  else
    select count(*) into total_orders
    from public.delivery_orders
    where batch_id = selected_order.batch_id
      and status in ('pending','confirmed');

    if total_orders < 2 or total_orders > 7
       or total_orders <> (
         select count(*)
         from public.delivery_orders
         where batch_id = selected_order.batch_id
       ) then
      raise exception 'This batch is no longer fully available.';
    end if;

    if p_order_sequence is null then
      raise exception 'A route sequence is required for a bulk batch.';
    end if;

    supplied_count := cardinality(p_order_sequence);

    if supplied_count <> total_orders
       or (
         select count(distinct supplied.order_id)
         from unnest(p_order_sequence) as supplied(order_id)
       ) <> total_orders
       or exists (
         select 1
         from unnest(p_order_sequence) as supplied(order_id)
         where not exists (
           select 1
           from public.delivery_orders actual
           where actual.id = supplied.order_id
             and actual.batch_id = selected_order.batch_id
         )
       ) then
      raise exception 'The route sequence does not match this batch.';
    end if;
  end if;

  -- The unique partial index rejects a second active task for this rider.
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
      sequence_no := sequence_no + 1;
      insert into public.rider_task_orders(task_id,order_id,stop_sequence)
      values (new_task_id,batch_order_id,sequence_no);
    end loop;
  end if;

  update public.delivery_orders
  set status = 'assigned',
      rider_task_id = new_task_id,
      accepted_at = now(),
      history_date = (now() at time zone 'Asia/Kuwait')::date,
      updated_at = now()
  where id in (
    select rto.order_id
    from public.rider_task_orders rto
    where rto.task_id = new_task_id
  );

  insert into public.rider_task_events(task_id,rider_user_id,event_type)
  values (new_task_id,rider_id,'accepted');

  return new_task_id;
end;
$$;

-- 10. Rider actions: pickup, start delivery, cancel before pickup,
-- or request reassignment for administrator review.
create or replace function public.rider_task_action(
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
begin
  if rider_id is null then
    raise exception 'Please sign in.';
  end if;

  select * into current_task
  from public.rider_tasks
  where id = p_task_id
    and rider_user_id = rider_id
  for update;

  if not found then
    raise exception 'Task not found.';
  end if;

  if p_action = 'pickup' and current_task.status = 'accepted' then
    update public.rider_tasks
    set status = 'picked_up',picked_up_at = now(),updated_at = now()
    where id = p_task_id;

    update public.delivery_orders
    set status = 'picked_up',picked_up_at = now(),updated_at = now()
    where rider_task_id = p_task_id;

  elsif p_action = 'start_delivery' and current_task.status = 'picked_up' then
    update public.rider_tasks
    set status = 'in_progress',updated_at = now()
    where id = p_task_id;

    update public.delivery_orders
    set status = 'in_transit',updated_at = now()
    where rider_task_id = p_task_id;

  elsif p_action = 'cancel' and current_task.status = 'accepted' then

    if nullif(trim(coalesce(p_reason,'')),'') is null then
      raise exception 'Please provide a cancellation reason.';
    end if;

    update public.rider_tasks
    set status = 'cancelled',
        cancelled_at = now(),
        cancellation_reason = left(coalesce(p_reason,''),500),
        updated_at = now()
    where id = p_task_id;

    update public.delivery_orders
    set status = 'pending',
        rider_task_id = null,
        accepted_at = null,
        history_date = null,
        updated_at = now()
    where rider_task_id = p_task_id;

  elsif p_action = 'request_reassignment'
    and current_task.status in ('picked_up','in_progress') then

    if nullif(trim(coalesce(p_reason,'')),'') is null then
      raise exception 'Please provide a reason for reassignment.';
    end if;

    insert into public.rider_reassignment_requests(
      task_id,rider_user_id,reason
    )
    values (
      p_task_id,rider_id,left(trim(p_reason),500)
    );

    update public.rider_tasks
    set status = 'review_required',updated_at = now()
    where id = p_task_id;

  else
    raise exception 'This action is not allowed for the current task status.';
  end if;

  insert into public.rider_task_events(
    task_id,rider_user_id,event_type,event_note
  )
  values (
    p_task_id,rider_id,p_action,left(coalesce(p_reason,''),500)
  );
end;
$$;

-- 11. Complete one delivery stop at a time.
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
  has_non_delivered boolean;
begin
  if rider_id is null then
    raise exception 'Please sign in.';
  end if;

  if p_result not in ('delivered','failed','returned') then
    raise exception 'Invalid stop result.';
  end if;

  select * into task_record
  from public.rider_tasks
  where id = p_task_id
    and rider_user_id = rider_id
  for update;

  if not found or task_record.status not in ('picked_up','in_progress') then
    raise exception 'This task cannot be updated.';
  end if;

  update public.rider_task_orders
  set stop_status = p_result,
      completed_at = now()
  where task_id = p_task_id
    and order_id = p_order_id
    and stop_status = 'pending';

  if not found then
    raise exception 'This stop is not pending.';
  end if;

  update public.delivery_orders
  set status = case
        when p_result = 'delivered' then 'delivered'
        when p_result = 'returned' then 'returned'
        else 'in_transit'
      end,
      delivered_at = case when p_result = 'delivered' then now() else delivered_at end,
      returned_at = case when p_result = 'returned' then now() else returned_at end,
      updated_at = now()
  where id = p_order_id
    and rider_task_id = p_task_id;

  if not found then
    raise exception 'The delivery order could not be updated. Stop completion cancelled.';
  end if;

  insert into public.rider_task_events(
    task_id,rider_user_id,event_type,event_note
  )
  values (
    p_task_id,rider_id,'stop_' || p_result,left(coalesce(p_note,''),500)
  );

  select count(*) into remaining
  from public.rider_task_orders
  where task_id = p_task_id
    and stop_status = 'pending';

  select exists (
    select 1
    from public.rider_task_orders
    where task_id = p_task_id
      and stop_status <> 'delivered'
  ) into has_non_delivered;

  if remaining > 0 then
    -- Keep the task active while other stops are still pending.
    update public.rider_tasks
    set status = 'in_progress',updated_at = now()
    where id = p_task_id;

  elsif not has_non_delivered then
    -- Close only when every stop was delivered successfully.
    update public.rider_tasks
    set status = 'delivered',delivered_at = now(),updated_at = now()
    where id = p_task_id;

    insert into public.rider_task_events(task_id,rider_user_id,event_type)
    values (p_task_id,rider_id,'delivered');

  else
    -- All stops have been attempted, but at least one was unsuccessful.
    -- Keep the task active until an administrator reviews the case.
    insert into public.rider_reassignment_requests(
      task_id,rider_user_id,reason
    )
    values (
      p_task_id,rider_id,
      'One or more delivery stops were unsuccessful and require administrator review.'
    )
    on conflict (task_id) do nothing;

    update public.rider_tasks
    set status = 'review_required',updated_at = now()
    where id = p_task_id;
  end if;

  return jsonb_build_object(
    'remaining_stops',remaining,
    'task_completed',remaining = 0 and not has_non_delivered,
    'administrator_review_required',remaining = 0 and has_non_delivered
  );
end;
$$;

-- 12. Remove the obsolete whole-task update function if it exists.
-- The individual-stop workflow above replaces it.
drop function if exists public.rider_update_task(uuid,text,text);

-- 12.1 Private customer details for the rider assigned to a task.
-- No general rider SELECT access is granted on delivery_orders.
create or replace function public.rider_task_details(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rider_id uuid := auth.uid();
  result jsonb;
begin
  if rider_id is null then
    raise exception 'Please sign in.';
  end if;

  if not exists (
    select 1
    from public.rider_tasks t
    where t.id = p_task_id
      and t.rider_user_id = rider_id
  ) then
    raise exception 'Task not found or access denied.';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'order_id',o.id,
        'order_number',o.order_number,
        'customer_name',o.customer_name,
        'customer_mobile',o.customer_mobile,
        'delivery_address',o.delivery_address,
        'delivery_area',o.delivery_area,
        'delivery_block',o.delivery_block,
        'delivery_street',o.delivery_street,
        'delivery_building',o.delivery_building,
        'delivery_instructions',o.delivery_instructions,
        'delivery_lat',o.delivery_lat,
        'delivery_lng',o.delivery_lng,
        'stop_sequence',rto.stop_sequence,
        'stop_status',rto.stop_status
      )
      order by rto.stop_sequence
    ),
    '[]'::jsonb
  )
  into result
  from public.rider_task_orders rto
  join public.delivery_orders o
    on o.id = rto.order_id
   and o.rider_task_id = p_task_id
  where rto.task_id = p_task_id;

  return result;
end;
$$;

-- 13. Restrict RPC execution.
revoke all on function public.rider_available_tasks() from public, anon;
revoke all on function public.rider_accept_task(uuid,uuid[]) from public, anon;
revoke all on function public.rider_task_action(uuid,text,text) from public, anon;
revoke all on function public.rider_complete_stop(uuid,uuid,text,text) from public, anon;
revoke all on function public.rider_task_details(uuid) from public, anon;

grant execute on function public.rider_available_tasks() to authenticated;
grant execute on function public.rider_accept_task(uuid,uuid[]) to authenticated;
grant execute on function public.rider_task_action(uuid,text,text) to authenticated;
grant execute on function public.rider_complete_stop(uuid,uuid,text,text) to authenticated;
grant execute on function public.rider_task_details(uuid) to authenticated;

commit;
