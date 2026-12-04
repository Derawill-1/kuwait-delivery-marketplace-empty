-- A Rider who reaches the vendor for an authorized return but finds it closed
-- must pause and receive explicit Customer Care instructions.

create table if not exists public.rider_vendor_return_issues (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.rider_tasks(id) on delete restrict,
  order_id uuid not null references public.delivery_orders(id) on delete restrict,
  rider_user_id uuid not null references auth.users(id) on delete restrict,
  support_case_id uuid not null unique references public.admin_support_cases(id) on delete restrict,
  task_status_before_review text not null,
  reported_lat double precision not null,
  reported_lng double precision not null,
  accuracy_m numeric not null,
  captured_at timestamptz not null,
  location_url text not null,
  status text not null default 'pending'
    check (status in ('pending','instructions_sent','acknowledged')),
  instruction text,
  resume_task boolean,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists rider_vendor_return_one_open_issue_per_order
  on public.rider_vendor_return_issues(order_id) where status in ('pending','instructions_sent');

alter table public.rider_vendor_return_issues enable row level security;
revoke all on public.rider_vendor_return_issues from public,anon,authenticated;

create or replace function public.rider_report_vendor_closed_on_return(
  p_task_id uuid,
  p_order_id uuid,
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
  v_issue_id uuid;
  v_max_accuracy numeric:=50;
  v_radius numeric:=100;
  v_distance_m double precision;
  v_location_url text;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if p_lat is null or p_lng is null or p_accuracy_m is null or p_accuracy_m<=0
     or p_captured_at is null or p_captured_at<now()-interval '60 seconds'
     or p_captured_at>now()+interval '5 seconds'
     or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'A fresh current location is required.';
  end if;

  select coalesce((setting_value #>> '{}')::numeric,50) into v_max_accuracy
  from public.platform_settings where setting_key='rider_location_max_accuracy_m';
  v_max_accuracy:=coalesce(v_max_accuracy,50);
  if p_accuracy_m>v_max_accuracy then raise exception 'Location accuracy is too low. Please retry.'; end if;

  select coalesce((setting_value #>> '{}')::numeric,100) into v_radius
  from public.platform_settings where setting_key='rider_pickup_geofence_m';
  v_radius:=coalesce(v_radius,100);

  select * into v_task from public.rider_tasks
  where id=p_task_id and rider_user_id=v_rider for update;
  if not found or v_task.status not in ('picked_up','in_progress') then
    raise exception 'A vendor-closed return can only be reported during an active return.';
  end if;

  select * into v_order from public.delivery_orders
  where id=p_order_id and rider_task_id=p_task_id for update;
  if not found then raise exception 'This order is not assigned to your active task.'; end if;
  if v_order.pickup_lat is null or v_order.pickup_lng is null then raise exception 'Vendor pickup coordinates are unavailable.'; end if;
  if not exists(select 1 from public.rider_task_orders
    where task_id=p_task_id and order_id=p_order_id and stop_status='picked_up') then
    raise exception 'Only a picked-up package can be returned.';
  end if;
  if not (
    exists(select 1 from public.rider_return_requests where task_id=p_task_id and order_id=p_order_id and status='authorized')
    or exists(select 1 from public.rider_delivery_change_requests where task_id=p_task_id and order_id=p_order_id and status='return_authorized')
  ) then
    raise exception 'Customer Care must authorize the return before reporting a vendor-closed return.';
  end if;
  if exists(select 1 from public.rider_vendor_return_issues
    where order_id=p_order_id and status in ('pending','instructions_sent')) then
    raise exception 'A vendor-closed return instruction request is already active.';
  end if;

  v_distance_m:=6371000*acos(least(1,greatest(-1,
    sin(radians(p_lat))*sin(radians(v_order.pickup_lat))
    +cos(radians(p_lat))*cos(radians(v_order.pickup_lat))*cos(radians(p_lng-v_order.pickup_lng))
  )));
  if v_distance_m>v_radius+p_accuracy_m then
    raise exception 'Move to the vendor location before reporting that the vendor is closed.';
  end if;

  v_location_url:='https://maps.google.com/?q='||p_lat::text||','||p_lng::text;
  insert into public.admin_support_cases(
    category,priority,status,subject,description,order_id,vendor_user_id,rider_user_id,created_by
  )
  values(
    'delivery','urgent','open','Rider returned to vendor but vendor is closed',
    jsonb_build_object(
      'task_id',p_task_id,'order_id',p_order_id,'rider_user_id',v_rider,
      'vendor_user_id',v_order.vendor_user_id,'reported_lat',p_lat,'reported_lng',p_lng,
      'accuracy_m',p_accuracy_m,'distance_to_vendor_m',round(v_distance_m::numeric,1),
      'current_location_link',v_location_url,
      'instruction_required','Customer Care must provide further instructions. Rider must not self-complete the return.'
    )::text,
    p_order_id,v_order.vendor_user_id,v_rider,v_rider
  )
  returning id,case_number into v_case_id,v_case_number;

  insert into public.rider_vendor_return_issues(
    task_id,order_id,rider_user_id,support_case_id,task_status_before_review,
    reported_lat,reported_lng,accuracy_m,captured_at,location_url
  )
  values(p_task_id,p_order_id,v_rider,v_case_id,v_task.status,
    p_lat,p_lng,p_accuracy_m,p_captured_at,v_location_url)
  returning id into v_issue_id;

  update public.rider_tasks set status='review_required',updated_at=now() where id=p_task_id;
  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(p_task_id,v_rider,'vendor_closed_on_return_reported',
    jsonb_build_object('issue_id',v_issue_id,'order_id',p_order_id,'case_id',v_case_id,
      'case_number',v_case_number,'location_url',v_location_url)::text);

  return jsonb_build_object('success',true,'issue_id',v_issue_id,'case_id',v_case_id,
    'case_number',v_case_number,'location_url',v_location_url,'task_paused',true);
end;
$function$;

create or replace function public.rabta_admin_reply_vendor_closed_return(
  p_case_id uuid,
  p_instruction text,
  p_resume_task boolean default true
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_issue public.rider_vendor_return_issues%rowtype;
  v_note text;
begin
  if not public.rabta_admin_has_permission('support.manage') then raise exception 'Permission denied'; end if;
  if nullif(trim(coalesce(p_instruction,'')),'') is null then
    raise exception 'Enter the instructions for the Rider.';
  end if;

  select * into v_issue from public.rider_vendor_return_issues
  where support_case_id=p_case_id for update;
  if not found or v_issue.status not in ('pending','instructions_sent','acknowledged') then
    raise exception 'This vendor-closed return case is no longer awaiting instructions.';
  end if;

  v_note:=trim(p_instruction);
  update public.rider_vendor_return_issues
  set status='instructions_sent',instruction=v_note,resume_task=coalesce(p_resume_task,true),
      reviewed_by=auth.uid(),reviewed_at=now()
  where id=v_issue.id;

  if coalesce(p_resume_task,true) then
    update public.rider_tasks set status=v_issue.task_status_before_review,updated_at=now()
    where id=v_issue.task_id and status='review_required';
    if not found then raise exception 'The Rider task could not be resumed.'; end if;
    update public.admin_support_cases
    set status='resolved',resolution_note=v_note,updated_at=now(),resolved_at=now()
    where id=p_case_id;
  else
    update public.admin_support_cases
    set status='in_progress',resolution_note=v_note,updated_at=now(),resolved_at=null
    where id=p_case_id;
  end if;

  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(v_issue.task_id,v_issue.rider_user_id,'vendor_closed_return_instructions_sent',
    jsonb_build_object('issue_id',v_issue.id,'order_id',v_issue.order_id,
      'instruction',v_note,'resume_task',coalesce(p_resume_task,true),
      'reviewed_by',auth.uid())::text);

  perform public.rabta_admin_write_audit(
    'rider.vendor_closed_return_instructions_sent','rider_vendor_return_issue',v_issue.id::text,
    jsonb_build_object('order_id',v_issue.order_id,'resume_task',coalesce(p_resume_task,true))
  );

  return jsonb_build_object('success',true,'resume_task',coalesce(p_resume_task,true),
    'instruction',v_note);
end;
$function$;

create or replace function public.rider_vendor_closed_return_status(
  p_task_id uuid,
  p_order_id uuid
) returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $function$
declare
  v_rider uuid:=auth.uid();
  v_issue public.rider_vendor_return_issues%rowtype;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if not exists(select 1 from public.rider_tasks where id=p_task_id and rider_user_id=v_rider) then
    raise exception 'This task does not belong to your account.';
  end if;
  select * into v_issue from public.rider_vendor_return_issues
  where task_id=p_task_id and order_id=p_order_id
  order by created_at desc limit 1;
  if not found then return jsonb_build_object('status','none'); end if;
  return jsonb_build_object('issue_id',v_issue.id,'status',v_issue.status,
    'instruction',v_issue.instruction,'resume_task',v_issue.resume_task,
    'reviewed_at',v_issue.reviewed_at,'acknowledged_at',v_issue.acknowledged_at);
end;
$function$;

create or replace function public.rider_ack_vendor_closed_return(
  p_task_id uuid,
  p_order_id uuid
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_rider uuid:=auth.uid();
  v_issue public.rider_vendor_return_issues%rowtype;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  select * into v_issue from public.rider_vendor_return_issues
  where task_id=p_task_id and order_id=p_order_id and rider_user_id=v_rider
    and status='instructions_sent' for update;
  if not found then raise exception 'No Customer Care instructions are awaiting acknowledgement.'; end if;
  update public.rider_vendor_return_issues set status='acknowledged',acknowledged_at=now()
  where id=v_issue.id;
  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(p_task_id,v_rider,'vendor_closed_return_instructions_acknowledged',
    jsonb_build_object('issue_id',v_issue.id,'order_id',p_order_id)::text);
  return jsonb_build_object('success',true,'status','acknowledged');
end;
$function$;

revoke all on function public.rider_report_vendor_closed_on_return(uuid,uuid,double precision,double precision,numeric,timestamptz) from public,anon,authenticated;
grant execute on function public.rider_report_vendor_closed_on_return(uuid,uuid,double precision,double precision,numeric,timestamptz) to authenticated;
revoke all on function public.rabta_admin_reply_vendor_closed_return(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.rabta_admin_reply_vendor_closed_return(uuid,text,boolean) to authenticated;
revoke all on function public.rider_vendor_closed_return_status(uuid,uuid) from public,anon,authenticated;
grant execute on function public.rider_vendor_closed_return_status(uuid,uuid) to authenticated;
revoke all on function public.rider_ack_vendor_closed_return(uuid,uuid) from public,anon,authenticated;
grant execute on function public.rider_ack_vendor_closed_return(uuid,uuid) to authenticated;
