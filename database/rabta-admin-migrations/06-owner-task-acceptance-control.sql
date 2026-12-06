-- RABTA Owner Operations Control Centre — first enforced control.
-- Pauses NEW rider task acceptance only. Existing accepted/in-progress tasks are untouched.
-- Apply after 05-owner-bi-growth-summary.sql.
begin;

insert into public.platform_settings(setting_key,setting_value,description)
values (
  'rider_task_acceptance_enabled',
  '1'::jsonb,
  'Owner-controlled switch for accepting new rider tasks. Does not interrupt active tasks.'
)
on conflict(setting_key) do nothing;

create or replace function public.rabta_owner_set_task_acceptance_enabled(
  p_enabled boolean,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := nullif(trim(coalesce(p_reason,'')), '');
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  if p_enabled is null then raise exception 'A control state is required'; end if;
  if v_reason is null or length(v_reason) < 10 or length(v_reason) > 500 then
    raise exception 'Enter an operational reason between 10 and 500 characters';
  end if;
  if not exists (
    select 1 from public.admin_staff s
    where s.user_id = v_actor and s.is_active = true and s.role_key = 'owner'
  ) then
    raise exception 'Only the active Platform Owner can change task acceptance controls';
  end if;

  insert into public.platform_settings(setting_key,setting_value,description,updated_by)
  values (
    'rider_task_acceptance_enabled',
    to_jsonb(case when p_enabled then 1 else 0 end),
    'Owner-controlled switch for accepting new rider tasks. Does not interrupt active tasks.',
    v_actor
  )
  on conflict(setting_key) do update
    set setting_value = excluded.setting_value,
        description = excluded.description,
        updated_at = now(),
        updated_by = v_actor;

  insert into public.admin_audit_log(actor_id,action,target_type,target_id,details)
  values (
    v_actor,
    'operations.rider_task_acceptance_changed',
    'platform_setting',
    'rider_task_acceptance_enabled',
    jsonb_build_object('enabled',p_enabled,'reason',v_reason)
  );

  return jsonb_build_object('success',true,'enabled',p_enabled);
end;
$$;

-- Preserve the latest payment-gated, batch-locking acceptance implementation.
-- The setting row is locked FOR SHARE so a concurrent Owner pause serializes with task acceptance.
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
  v_acceptance_enabled text;
begin
  if rider_id is null then
    raise exception 'Please sign in.';
  end if;

  select coalesce(ps.setting_value #>> '{}','1')
    into v_acceptance_enabled
  from public.platform_settings ps
  where ps.setting_key = 'rider_task_acceptance_enabled'
  for share;

  if coalesce(v_acceptance_enabled,'1') not in ('1','true') then
    raise exception 'RABTA has temporarily paused acceptance of new delivery tasks. Any task you have already accepted remains unaffected.';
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

  if not found or selected_order.status not in ('pending','confirmed') or not public.rabta_dispatch_allowed(selected_order.payment_status) then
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

revoke all on function public.rabta_owner_set_task_acceptance_enabled(boolean,text) from public, anon, authenticated;
grant execute on function public.rabta_owner_set_task_acceptance_enabled(boolean,text) to authenticated;

commit;
