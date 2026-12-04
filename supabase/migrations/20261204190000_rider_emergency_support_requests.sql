-- Stage-aware Rider emergency requests. The emergency is reviewed by Customer Care;
-- the task is paused until a decision is recorded.

alter table public.rider_tasks
  add column if not exists delivery_deadline_at timestamptz;

create table if not exists public.rider_emergency_requests (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.rider_tasks(id) on delete restrict,
  order_id uuid not null references public.delivery_orders(id) on delete restrict,
  rider_user_id uuid not null references auth.users(id) on delete restrict,
  support_case_id uuid not null unique references public.admin_support_cases(id) on delete restrict,
  stage text not null check (stage in ('pre_arrival','post_pickup')),
  reason text not null check (reason in ('Vehicle breakdown','Accident','Other emergency')),
  reported_lat double precision not null,
  reported_lng double precision not null,
  accuracy_m numeric not null,
  captured_at timestamptz not null,
  location_url text not null,
  task_status_before_review text not null,
  status text not null default 'pending'
    check (status in ('pending','extra_time_authorized','replacement_required','rejected','recovery_created')),
  extra_time_minutes integer,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);

create unique index if not exists rider_emergency_one_pending_per_task
  on public.rider_emergency_requests(task_id) where status='pending';

alter table public.rider_emergency_requests enable row level security;
revoke all on public.rider_emergency_requests from public,anon,authenticated;

create or replace function public.rider_request_emergency_support(
  p_task_id uuid,
  p_order_id uuid,
  p_stage text,
  p_reason text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m numeric,
  p_captured_at timestamptz
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_rider uuid:=auth.uid();
  v_task public.rider_tasks%rowtype;
  v_order public.delivery_orders%rowtype;
  v_case_id uuid;
  v_case_number text;
  v_request_id uuid;
  v_max_accuracy numeric;
  v_location_url text;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if trim(coalesce(p_stage,'')) not in ('pre_arrival','post_pickup') then raise exception 'Select the current delivery stage.'; end if;
  if trim(coalesce(p_reason,'')) not in ('Vehicle breakdown','Accident','Other emergency') then
    raise exception 'Select a valid emergency reason.';
  end if;
  if p_lat is null or p_lng is null or p_accuracy_m is null or p_accuracy_m<=0
     or p_captured_at is null or p_captured_at<now()-interval '60 seconds'
     or p_captured_at>now()+interval '5 seconds'
     or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'A fresh current location is required for an emergency request.';
  end if;

  select coalesce((setting_value #>> '{}')::numeric,50)
  into v_max_accuracy from public.platform_settings
  where setting_key='rider_location_max_accuracy_m';
  v_max_accuracy:=coalesce(v_max_accuracy,50);
  if p_accuracy_m>v_max_accuracy then
    raise exception 'Location accuracy is too low. Please retry and share a clearer location.';
  end if;

  select * into v_task
  from public.rider_tasks
  where id=p_task_id and rider_user_id=v_rider
  for update;

  if not found then raise exception 'This task does not belong to your account.'; end if;

  select o.* into v_order
  from public.delivery_orders o
  join public.rider_task_orders x on x.order_id=o.id
  where x.task_id=p_task_id and x.order_id=p_order_id
    and o.rider_task_id=p_task_id
  for update of o;

  if not found then raise exception 'This order is not assigned to your active task.'; end if;

  if p_stage='pre_arrival' then
    if v_task.status<>'accepted' or not exists(
      select 1 from public.rider_task_orders
      where task_id=p_task_id and order_id=p_order_id and stop_status='pending'
    ) then
      raise exception 'Pre-arrival emergencies can only be reported before pickup.';
    end if;
  else
    if v_task.status not in ('picked_up','in_progress') or not exists(
      select 1 from public.rider_task_orders
      where task_id=p_task_id and order_id=p_order_id and stop_status='picked_up'
    ) then
      raise exception 'Post-pickup emergencies require a package already collected from the vendor.';
    end if;
  end if;

  if exists(select 1 from public.rider_emergency_requests where task_id=p_task_id and status in ('pending','replacement_required')) then
    raise exception 'A Customer Care emergency decision is already active for this task.';
  end if;

  v_location_url:='https://maps.google.com/?q='||p_lat::text||','||p_lng::text;

  insert into public.admin_support_cases(
    category,priority,status,subject,description,order_id,rider_user_id,created_by
  )
  values(
    'delivery','urgent','open','Rider emergency requires Customer Care',
    jsonb_build_object(
      'task_id',p_task_id,'order_id',p_order_id,'rider_user_id',v_rider,
      'stage',trim(p_stage),'reason',trim(p_reason),'reported_lat',p_lat,'reported_lng',p_lng,
      'accuracy_m',p_accuracy_m,'captured_at',p_captured_at,
      'original_rider_earning',v_order.rider_pay,'task_type',v_task.task_type,
      'current_location_link',v_location_url,
      'decision_options',jsonb_build_array('allow_extra_time','request_replacement'),
      'policy','Customer Care must decide whether to allow extra time or arrange a replacement rider.'
    )::text,
    p_order_id,v_rider,v_rider
  )
  returning id,case_number into v_case_id,v_case_number;

  insert into public.rider_emergency_requests(
    task_id,order_id,rider_user_id,support_case_id,stage,reason,
    reported_lat,reported_lng,accuracy_m,captured_at,location_url,task_status_before_review
  )
  values(
    p_task_id,p_order_id,v_rider,v_case_id,trim(p_stage),trim(p_reason),
    p_lat,p_lng,p_accuracy_m,p_captured_at,v_location_url,v_task.status
  )
  returning id into v_request_id;

  update public.rider_tasks set status='review_required',updated_at=now() where id=p_task_id;

  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(
    p_task_id,v_rider,'rider_emergency_requested',
    jsonb_build_object(
      'request_id',v_request_id,'order_id',p_order_id,'stage',p_stage,
      'reason',p_reason,'case_id',v_case_id,'case_number',v_case_number,
      'location_url',v_location_url
    )::text
  );

  return jsonb_build_object(
    'success',true,'request_id',v_request_id,'case_id',v_case_id,
    'case_number',v_case_number,'location_url',v_location_url,'task_paused',true
  );
end;
$function$;

create or replace function public.rabta_admin_review_rider_emergency(
  p_case_id uuid,
  p_decision text,
  p_extra_time_minutes integer default null,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_request public.rider_emergency_requests%rowtype;
  v_note text;
  v_deadline timestamptz;
  v_task_status_after text;
begin
  if not public.rabta_admin_has_permission('support.manage') then raise exception 'Permission denied'; end if;
  if trim(coalesce(p_decision,'')) not in ('allow_extra_time','request_replacement','reject') then
    raise exception 'Select a valid emergency decision.';
  end if;
  if p_decision='allow_extra_time' and (p_extra_time_minutes is null or p_extra_time_minutes not between 1 and 1440) then
    raise exception 'Enter an extension between 1 and 1440 minutes.';
  end if;

  select * into v_request
  from public.rider_emergency_requests
  where support_case_id=p_case_id
  for update;

  if not found or v_request.status not in ('pending','replacement_required') then
    raise exception 'This emergency request is no longer awaiting a decision.';
  end if;

  if v_request.status='replacement_required' and p_decision='request_replacement' then
    raise exception 'Replacement recovery is already pending for this emergency.';
  end if;

  v_note:=coalesce(nullif(trim(p_note),''),case p_decision
    when 'allow_extra_time' then 'Customer Care authorized additional delivery time.'
    when 'request_replacement' then 'Customer Care approved a replacement rider; recovery dispatch is required.'
    else 'Customer Care rejected the emergency request.'
  end);

  if p_decision='allow_extra_time' then
    update public.rider_tasks
    set status=v_request.task_status_before_review,
        delivery_deadline_at=greatest(coalesce(delivery_deadline_at,now()),now())
          + make_interval(mins=>p_extra_time_minutes),
        updated_at=now()
    where id=v_request.task_id and status='review_required'
    returning delivery_deadline_at into v_deadline;
    if not found then raise exception 'The Rider task could not be resumed.'; end if;
    v_task_status_after:=v_request.task_status_before_review;

    update public.rider_emergency_requests
    set status='extra_time_authorized',extra_time_minutes=p_extra_time_minutes,
        reviewed_by=auth.uid(),reviewed_at=now(),review_note=v_note
    where id=v_request.id;

    update public.admin_support_cases
    set status='resolved',resolution_note=v_note,updated_at=now(),resolved_at=now()
    where id=p_case_id;
  elsif p_decision='request_replacement' then
    if v_request.stage='pre_arrival' then
      update public.rider_task_orders
      set stop_status='skipped',completed_at=now()
      where task_id=v_request.task_id and order_id=v_request.order_id and stop_status='pending';
      if not found then raise exception 'The pre-arrival order is no longer awaiting pickup.'; end if;

      update public.delivery_orders
      set status='confirmed',rider_task_id=null,accepted_at=null,history_date=null,
          batch_id=null,updated_at=now()
      where id=v_request.order_id and rider_task_id=v_request.task_id;
      if not found then raise exception 'The pre-arrival order could not be released for reassignment.'; end if;

      if exists(select 1 from public.rider_task_orders
        where task_id=v_request.task_id and order_id<>v_request.order_id
          and stop_status in ('pending','picked_up')) then
        update public.rider_tasks
        set status=v_request.task_status_before_review,updated_at=now()
        where id=v_request.task_id and status='review_required';
      else
        update public.rider_tasks
        set status='cancelled',cancelled_at=now(),
            cancellation_reason='Customer Care reassigned a pre-arrival emergency task.',
            updated_at=now()
        where id=v_request.task_id and status='review_required';
      end if;

      select status into v_task_status_after from public.rider_tasks where id=v_request.task_id;
      v_note:=coalesce(nullif(trim(p_note),''),'Customer Care released the pre-arrival order to normal Rider dispatch.');

      update public.rider_emergency_requests
      set status='recovery_created',reviewed_by=auth.uid(),reviewed_at=now(),review_note=v_note
      where id=v_request.id;

      update public.admin_support_cases
      set status='resolved',resolution_note='Pre-arrival order released to the normal Rider dispatch queue. '||v_note,
          updated_at=now(),resolved_at=now()
      where id=p_case_id;
    else
      v_task_status_after:='review_required';
      update public.rider_emergency_requests
      set status='replacement_required',reviewed_by=auth.uid(),reviewed_at=now(),review_note=v_note
      where id=v_request.id;

      update public.admin_support_cases
      set status='in_progress',resolution_note=v_note,updated_at=now(),resolved_at=null
      where id=p_case_id;
    end if;
  else
    update public.rider_emergency_requests
    set status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),review_note=v_note
    where id=v_request.id;

    update public.rider_tasks
    set status=v_request.task_status_before_review,updated_at=now()
    where id=v_request.task_id and status='review_required';
    v_task_status_after:=v_request.task_status_before_review;

    update public.admin_support_cases
    set status='resolved',resolution_note=v_note,updated_at=now(),resolved_at=now()
    where id=p_case_id;
  end if;

  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(
    v_request.task_id,v_request.rider_user_id,
    case
      when p_decision='allow_extra_time' then 'rider_emergency_extra_time_authorized'
      when p_decision='request_replacement' and v_request.stage='pre_arrival' then 'rider_emergency_pre_arrival_reassigned'
      when p_decision='request_replacement' then 'rider_emergency_replacement_required'
      else 'rider_emergency_rejected'
    end,
    jsonb_build_object(
      'request_id',v_request.id,'order_id',v_request.order_id,
      'stage',v_request.stage,'reason',v_request.reason,
      'decision',p_decision,'extra_time_minutes',p_extra_time_minutes,
      'delivery_deadline_at',v_deadline,'reviewed_by',auth.uid(),
      'review_note',v_note
    )::text
  );

  perform public.rabta_admin_write_audit(
    'rider.emergency_reviewed','rider_emergency_request',v_request.id::text,
    jsonb_build_object('decision',p_decision,'order_id',v_request.order_id,
      'rider_user_id',v_request.rider_user_id,'stage',v_request.stage,
      'extra_time_minutes',p_extra_time_minutes)
  );

  return jsonb_build_object(
    'success',true,'decision',p_decision,'task_status_restored',
    v_task_status_after,
    'delivery_deadline_at',v_deadline
  );
end;
$function$;

revoke all on function public.rider_request_emergency_support(uuid,uuid,text,text,double precision,double precision,numeric,timestamptz) from public,anon,authenticated;
grant execute on function public.rider_request_emergency_support(uuid,uuid,text,text,double precision,double precision,numeric,timestamptz) to authenticated;
revoke all on function public.rabta_admin_review_rider_emergency(uuid,text,integer,text) from public,anon,authenticated;
grant execute on function public.rabta_admin_review_rider_emergency(uuid,text,integer,text) to authenticated;
