-- Recovery tasks are a first-class task type, distinct from single and batch.
alter table public.rider_tasks drop constraint if exists rider_tasks_task_type_check;
alter table public.rider_tasks add constraint rider_tasks_task_type_check
  check (task_type in ('single','batch','recovery'));

-- Published recovery tasks for post-pickup emergencies. The original Rider and
-- replacement Rider must both confirm the physical handover before pickup can proceed.
create table if not exists public.rider_recovery_jobs (
  id uuid primary key default gen_random_uuid(),
  emergency_request_id uuid not null unique references public.rider_emergency_requests(id) on delete restrict,
  original_task_id uuid not null references public.rider_tasks(id) on delete restrict,
  order_id uuid not null references public.delivery_orders(id) on delete restrict,
  original_rider_user_id uuid not null references auth.users(id) on delete restrict,
  pickup_address text not null,
  pickup_lat double precision not null,
  pickup_lng double precision not null,
  pickup_contact_phone text not null,
  original_rider_earning numeric(12,3) not null check (original_rider_earning>0),
  original_rider_share numeric(12,3) not null check (original_rider_share>0),
  replacement_rider_share numeric(12,3) not null check (replacement_rider_share>0),
  status text not null default 'published'
    check (status in ('published','assigned','handed_over','completed','cancelled')),
  replacement_task_id uuid references public.rider_tasks(id) on delete set null,
  replacement_rider_user_id uuid references auth.users(id) on delete set null,
  original_handover_confirmed boolean not null default false,
  replacement_handover_confirmed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (original_rider_share<replacement_rider_share),
  check (original_rider_share+replacement_rider_share<=original_rider_earning)
);

create index if not exists rider_recovery_jobs_dispatch_idx
  on public.rider_recovery_jobs(status,created_at desc);
create unique index if not exists rider_recovery_one_active_job_per_order
  on public.rider_recovery_jobs(order_id) where status in ('published','assigned','handed_over');
alter table public.rider_recovery_jobs enable row level security;
revoke all on public.rider_recovery_jobs from public,anon,authenticated;

-- Pre-arrival replacement is a normal redispatch from the vendor. Post-pickup
-- replacement requires a published handover job and an explicit earnings split.
create or replace function public.rabta_admin_create_recovery_job(
  p_case_id uuid,
  p_original_rider_share numeric,
  p_replacement_rider_share numeric,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_request public.rider_emergency_requests%rowtype;
  v_order public.delivery_orders%rowtype;
  v_rider public.rider_profiles%rowtype;
  v_job_id uuid;
  v_note text;
  v_active_stops integer;
begin
  if not public.rabta_admin_has_permission('support.manage') then raise exception 'Permission denied'; end if;

  select * into v_request from public.rider_emergency_requests
  where support_case_id=p_case_id and status='replacement_required'
  for update;
  if not found then raise exception 'This emergency is not awaiting recovery dispatch.'; end if;
  if v_request.stage<>'post_pickup' then raise exception 'Pre-arrival replacements are redispatched through the normal Rider queue.'; end if;

  select * into v_order from public.delivery_orders
  where id=v_request.order_id and rider_task_id=v_request.task_id
  for update;
  if not found then raise exception 'The original delivery is no longer assigned to this Rider task.'; end if;
  if v_order.status not in ('picked_up','in_transit') then
    raise exception 'The original package must be picked up and in transit before recovery can be published.';
  end if;
  if not exists(select 1 from public.rider_tasks where id=v_request.task_id and status='review_required') then
    raise exception 'The original Rider task must remain paused during recovery setup.';
  end if;
  if coalesce(v_order.rider_pay,0)<=0 then raise exception 'The approved Rider earning is unavailable for recovery splitting.'; end if;
  if p_original_rider_share is null or p_replacement_rider_share is null
     or p_original_rider_share<=0 or p_replacement_rider_share<=0
     or p_original_rider_share>=p_replacement_rider_share
     or p_original_rider_share+p_replacement_rider_share>v_order.rider_pay then
    raise exception 'Enter positive shares where the original Rider receives less, and the combined amount does not exceed the original approved Rider earning of % KWD.',v_order.rider_pay;
  end if;

  select count(*) into v_active_stops from public.rider_task_orders
  where task_id=v_request.task_id and stop_status in ('pending','picked_up');
  if v_active_stops<>1 then
    raise exception 'Automatic recovery publishing currently requires a single active order. Keep this case open for manual batch recovery.';
  end if;

  select * into v_rider from public.rider_profiles where user_id=v_request.rider_user_id;
  if not found or nullif(trim(coalesce(v_rider.whatsapp_mobile,'')),'') is null then
    raise exception 'The original Rider phone number is missing; recovery cannot be published.';
  end if;

  v_note:=coalesce(nullif(trim(p_note),''),'Replacement Rider recovery task published.');
  insert into public.rider_recovery_jobs(
    emergency_request_id,original_task_id,order_id,original_rider_user_id,
    pickup_address,pickup_lat,pickup_lng,pickup_contact_phone,
    original_rider_earning,original_rider_share,replacement_rider_share
  )
  values(
    v_request.id,v_request.task_id,v_request.order_id,v_request.rider_user_id,
    'Rider handover location',v_request.reported_lat,v_request.reported_lng,
    v_rider.whatsapp_mobile,v_order.rider_pay,p_original_rider_share,p_replacement_rider_share
  )
  returning id into v_job_id;

  update public.rider_emergency_requests
  set status='recovery_created',reviewed_by=auth.uid(),reviewed_at=now(),review_note=v_note
  where id=v_request.id;

  update public.admin_support_cases
  set status='resolved',resolution_note=v_note,updated_at=now(),resolved_at=now()
  where id=p_case_id;

  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(
    v_request.task_id,v_request.rider_user_id,'rider_recovery_job_published',
    jsonb_build_object('recovery_job_id',v_job_id,'order_id',v_request.order_id,
      'pickup_location', 'https://maps.google.com/?q='||v_request.reported_lat::text||','||v_request.reported_lng::text,
      'original_rider_share',p_original_rider_share,
      'replacement_rider_share',p_replacement_rider_share,
      'published_by',auth.uid())::text
  );

  perform public.rabta_admin_write_audit(
    'rider.recovery_job_published','rider_recovery_job',v_job_id::text,
    jsonb_build_object('order_id',v_request.order_id,'original_rider_user_id',v_request.rider_user_id,
      'original_rider_share',p_original_rider_share,'replacement_rider_share',p_replacement_rider_share)
  );

  return jsonb_build_object('success',true,'recovery_job_id',v_job_id,'status','published',
    'original_rider_earning',v_order.rider_pay,'original_rider_share',p_original_rider_share,
    'replacement_rider_share',p_replacement_rider_share);
end;
$function$;

create or replace function public.rider_available_recovery_tasks()
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_result jsonb;
  v_rider uuid:=auth.uid();
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if not exists(select 1 from public.rider_profiles where user_id=v_rider
    and (suspended_until is null or suspended_until<=now())) then
    return '[]'::jsonb;
  end if;
  if exists(select 1 from public.rider_tasks where rider_user_id=v_rider
    and status in ('accepted','picked_up','in_progress','review_required')) then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'task_type','recovery','task_key',j.id,'recovery_job_id',j.id,
    'order_id',o.id,'order_number',o.order_number,'vendor_serial',o.vendor_serial,
    'vendor_order_number',o.vendor_order_number,
    'vendor_name','RABTA Rider Handover','vendor_number',null,
    'pickup_address',j.pickup_address,'pickup_lat',j.pickup_lat,'pickup_lng',j.pickup_lng,
    'delivery_area',o.delivery_area,'delivery_block',o.delivery_block,
    'delivery_lat',o.delivery_lat,'delivery_lng',o.delivery_lng,
    'distance_km',o.route_distance_km,'eta_minutes',o.estimated_duration_minutes,
    'rider_pay',j.replacement_rider_share,
    'schedule_type',o.schedule_type,'scheduled_date',o.scheduled_date,
    'window_start',o.delivery_window_start,'window_end',o.delivery_window_end,
    'created_at',j.created_at
  ) order by j.created_at), '[]'::jsonb)
  into v_result
  from public.rider_recovery_jobs j
  join public.delivery_orders o on o.id=j.order_id
  where j.status='published' and o.payment_status='paid'
    and public.rabta_dispatch_allowed(o.payment_status);

  return v_result;
end;
$function$;

create or replace function public.rider_accept_recovery_task(
  p_recovery_job_id uuid
) returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_rider uuid:=auth.uid();
  v_job public.rider_recovery_jobs%rowtype;
  v_profile public.rider_profiles%rowtype;
  v_task_id uuid;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  select * into v_profile from public.rider_profiles where user_id=v_rider and verification_status='approved';
  if not found then raise exception 'Your Rider account must be approved before accepting recovery tasks.'; end if;
  if v_profile.suspended_until is not null and v_profile.suspended_until>now() then
    raise exception 'Your Rider account is suspended until %.',to_char(v_profile.suspended_until at time zone 'Asia/Kuwait','YYYY-MM-DD HH24:MI');
  end if;
  if exists(select 1 from public.rider_tasks where rider_user_id=v_rider
    and status in ('accepted','picked_up','in_progress','review_required')) then
    raise exception 'Complete your active task before accepting a recovery task.';
  end if;

  select * into v_job from public.rider_recovery_jobs
  where id=p_recovery_job_id and status='published'
  for update;
  if not found then raise exception 'This recovery task is no longer available.'; end if;
  if not exists(select 1 from public.rider_tasks where id=v_job.original_task_id and status='review_required') then
    raise exception 'The original Rider task is no longer paused for recovery.';
  end if;
  if v_job.original_rider_user_id=v_rider then raise exception 'You cannot accept your own recovery task.'; end if;

  insert into public.rider_tasks(rider_user_id,task_type,batch_id)
  values(v_rider,'recovery',null) returning id into v_task_id;

  insert into public.rider_task_orders(task_id,order_id,stop_sequence)
  values(v_task_id,v_job.order_id,1);

  update public.delivery_orders
  set status='assigned',rider_task_id=v_task_id,accepted_at=now(),
      history_date=(now() at time zone 'Asia/Kuwait')::date,updated_at=now()
  where id=v_job.order_id and rider_task_id=v_job.original_task_id
    and status in ('picked_up','in_transit');
  if not found then raise exception 'The order could not be transferred to the recovery task.'; end if;

  update public.rider_recovery_jobs
  set status='assigned',replacement_task_id=v_task_id,replacement_rider_user_id=v_rider,updated_at=now()
  where id=v_job.id;

  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(v_job.original_task_id,v_job.original_rider_user_id,'rider_recovery_rider_assigned',
    jsonb_build_object('recovery_job_id',v_job.id,'replacement_rider_user_id',v_rider,'replacement_task_id',v_task_id)::text),
    (v_task_id,v_rider,'recovery_task_accepted',
    jsonb_build_object('recovery_job_id',v_job.id,'original_rider_user_id',v_job.original_rider_user_id)::text);

  return v_task_id;
end;
$function$;

create or replace function public.rider_recovery_details_for_task(
  p_task_id uuid
) returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $function$
declare
  v_rider uuid:=auth.uid();
  v_job public.rider_recovery_jobs%rowtype;
  v_original_name text;
  v_replacement_name text;
  v_replacement_phone text;
  v_role text;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  select * into v_job from public.rider_recovery_jobs
  where original_task_id=p_task_id or replacement_task_id=p_task_id
  order by created_at desc limit 1;
  if not found or v_rider not in (v_job.original_rider_user_id,coalesce(v_job.replacement_rider_user_id,'00000000-0000-0000-0000-000000000000'::uuid)) then
    raise exception 'Recovery task not found or access denied.';
  end if;
  v_role:=case when v_rider=v_job.original_rider_user_id then 'original' else 'replacement' end;
  select full_name into v_original_name from public.rider_profiles where user_id=v_job.original_rider_user_id;
  if v_job.replacement_rider_user_id is not null then
    select full_name,whatsapp_mobile into v_replacement_name,v_replacement_phone
    from public.rider_profiles where user_id=v_job.replacement_rider_user_id;
  end if;
  return jsonb_build_object(
    'recovery_job_id',v_job.id,'role',v_role,'status',v_job.status,
    'pickup_address',v_job.pickup_address,'pickup_lat',v_job.pickup_lat,'pickup_lng',v_job.pickup_lng,
    'pickup_contact_phone',v_job.pickup_contact_phone,
    'original_rider_name',v_original_name,
    'replacement_rider_name',v_replacement_name,'replacement_rider_phone',v_replacement_phone,
    'original_handover_confirmed',v_job.original_handover_confirmed,
    'replacement_handover_confirmed',v_job.replacement_handover_confirmed,
    'original_rider_share',v_job.original_rider_share,
    'replacement_rider_share',v_job.replacement_rider_share
  );
end;
$function$;

create or replace function public.rider_confirm_recovery_handover(
  p_recovery_job_id uuid
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_rider uuid:=auth.uid();
  v_job public.rider_recovery_jobs%rowtype;
  v_status text;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  select * into v_job from public.rider_recovery_jobs
  where id=p_recovery_job_id and status in ('assigned','handed_over')
  for update;
  if not found then raise exception 'This recovery handover is no longer active.'; end if;
  -- Check membership before returning even an already-completed handover state.
  if v_rider not in (v_job.original_rider_user_id,coalesce(v_job.replacement_rider_user_id,'00000000-0000-0000-0000-000000000000'::uuid)) then
    raise exception 'You are not part of this recovery handover.';
  end if;
  if v_job.status='handed_over' then
    return jsonb_build_object('success',true,'status','handed_over',
      'original_handover_confirmed',v_job.original_handover_confirmed,
      'replacement_handover_confirmed',v_job.replacement_handover_confirmed);
  end if;

  if not exists(select 1 from public.rider_tasks where id=v_job.original_task_id and status='review_required')
     or not exists(select 1 from public.rider_tasks where id=v_job.replacement_task_id and status='accepted') then
    raise exception 'Both Rider tasks must remain in the expected recovery state before handover confirmation.';
  end if;

  if v_rider=v_job.original_rider_user_id then
    update public.rider_recovery_jobs set original_handover_confirmed=true,updated_at=now() where id=v_job.id;
  elsif v_rider=v_job.replacement_rider_user_id then
    update public.rider_recovery_jobs set replacement_handover_confirmed=true,updated_at=now() where id=v_job.id;
  else
    raise exception 'You are not part of this recovery handover.';
  end if;

  select * into v_job from public.rider_recovery_jobs where id=p_recovery_job_id for update;
  if v_job.original_handover_confirmed and v_job.replacement_handover_confirmed then
    update public.rider_recovery_jobs set status='handed_over',updated_at=now() where id=v_job.id;
    update public.rider_tasks set status='cancelled',cancelled_at=now(),
      cancellation_reason='Package handed over to approved replacement Rider.',updated_at=now()
    where id=v_job.original_task_id and status='review_required';
    insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
    values(v_job.original_task_id,v_job.original_rider_user_id,'recovery_handover_confirmed',
      jsonb_build_object('recovery_job_id',v_job.id,'replacement_task_id',v_job.replacement_task_id)::text),
      (v_job.replacement_task_id,v_job.replacement_rider_user_id,'recovery_handover_confirmed',
      jsonb_build_object('recovery_job_id',v_job.id,'original_task_id',v_job.original_task_id)::text);
    v_status:='handed_over';
  else
    v_status:='assigned';
  end if;

  return jsonb_build_object('success',true,'status',v_status,
    'original_handover_confirmed',v_job.original_handover_confirmed,
    'replacement_handover_confirmed',v_job.replacement_handover_confirmed);
end;
$function$;

-- A recovery package cannot be picked up until both Riders confirm the handover.
create or replace function public.rabta_require_recovery_handover_before_pickup()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_job public.rider_recovery_jobs%rowtype;
begin
  if new.stop_status='picked_up' and old.stop_status is distinct from new.stop_status then
    select * into v_job from public.rider_recovery_jobs
    where replacement_task_id=new.task_id and status in ('assigned','handed_over')
    order by created_at desc limit 1;
    if found and v_job.status<>'handed_over' then
      raise exception 'Both Riders must confirm the physical handover before pickup can be confirmed.';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists rabta_require_recovery_handover_before_pickup on public.rider_task_orders;
create trigger rabta_require_recovery_handover_before_pickup
before update of stop_status on public.rider_task_orders
for each row execute function public.rabta_require_recovery_handover_before_pickup();

-- The replacement Rider verifies location at the original Rider's shared location,
-- not the vendor's saved pickup coordinates.
CREATE OR REPLACE FUNCTION public.rider_verified_stop_action(p_task_id uuid, p_order_id uuid, p_action text, p_lat double precision, p_lng double precision, p_accuracy_m numeric, p_captured_at timestamp with time zone, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rider uuid:=auth.uid(); v_task public.rider_tasks%rowtype; v_order public.delivery_orders%rowtype;
  v_target_lat double precision; v_target_lng double precision; v_radius numeric; v_max_accuracy numeric;
  v_distance double precision; v_result jsonb; v_change_return_id uuid; v_general_return_id uuid;
  v_exception_id uuid; v_authorized_exception_id uuid; v_gps_valid boolean:=true;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if p_action not in ('pickup','skip','deliver','return') then raise exception 'Unsupported location-verified action.'; end if;
  select * into v_task from public.rider_tasks where id=p_task_id and rider_user_id=v_rider for update;
  if not found then raise exception 'This task does not belong to your account.'; end if;
  select * into v_order from public.delivery_orders where id=p_order_id and rider_task_id=p_task_id;
  if not found then raise exception 'This order is not assigned to this task.'; end if;
  if p_action='skip' and exists(select 1 from public.rider_recovery_jobs where replacement_task_id=p_task_id) then
    raise exception 'Recovery packages cannot be skipped; contact Customer Care.';
  end if;
  if p_action='pickup' and exists(select 1 from public.rider_recovery_jobs where replacement_task_id=p_task_id and status<>'handed_over') then
    raise exception 'Both Riders must confirm the handover before pickup.';
  end if;

  if p_action in ('pickup','skip') then
    if v_task.status<>'accepted' then raise exception 'Pickup actions are not available in this task state.'; end if;
    select pickup_lat,pickup_lng into v_target_lat,v_target_lng
      from public.rider_recovery_jobs
      where replacement_task_id=p_task_id and status in ('assigned','handed_over')
      order by created_at desc limit 1;
    if not found then v_target_lat:=v_order.pickup_lat;v_target_lng:=v_order.pickup_lng; end if;
    select coalesce((setting_value #>> '{}')::numeric,100) into v_radius from public.platform_settings where setting_key='rider_pickup_geofence_m';
    v_radius:=coalesce(v_radius,100);
  elsif p_action='return' then
    if v_task.status not in ('picked_up','in_progress') then raise exception 'Return actions are not available in this task state.'; end if;
    select id into v_change_return_id from public.rider_delivery_change_requests where task_id=p_task_id and order_id=p_order_id and status='return_authorized' order by created_at desc limit 1;
    select id into v_general_return_id from public.rider_return_requests where task_id=p_task_id and order_id=p_order_id and status='authorized' order by created_at desc limit 1;
    if v_change_return_id is null and v_general_return_id is null then raise exception 'Customer Care has not authorized this return.'; end if;
    v_target_lat:=v_order.pickup_lat;v_target_lng:=v_order.pickup_lng;
    select coalesce((setting_value #>> '{}')::numeric,100) into v_radius from public.platform_settings where setting_key='rider_pickup_geofence_m';
    v_radius:=coalesce(v_radius,100);
  else
    if v_task.status not in ('picked_up','in_progress') then raise exception 'Delivery actions are not available in this task state.'; end if;
    if exists(select 1 from public.rider_delivery_change_requests where task_id=p_task_id and order_id=p_order_id and status='return_authorized')
       or exists(select 1 from public.rider_return_requests where task_id=p_task_id and order_id=p_order_id and status='authorized') then
      raise exception 'Customer Care has authorized a return. Return this package to the vendor instead of delivering it.';
    end if;
    v_target_lat:=v_order.delivery_lat;v_target_lng:=v_order.delivery_lng;
    select coalesce((setting_value #>> '{}')::numeric,100) into v_radius from public.platform_settings where setting_key='rider_delivery_geofence_m';
    v_radius:=coalesce(v_radius,100);
  end if;

  select coalesce((setting_value #>> '{}')::numeric,50) into v_max_accuracy from public.platform_settings where setting_key='rider_location_max_accuracy_m';
  v_max_accuracy:=coalesce(v_max_accuracy,50);
  if p_lat is null or p_lng is null or p_accuracy_m is null or p_accuracy_m<=0 or p_accuracy_m>v_max_accuracy
     or p_captured_at is null or p_captured_at<now()-interval '60 seconds' or p_captured_at>now()+interval '5 seconds' then v_gps_valid:=false; end if;
  if v_gps_valid and (p_lat not between -90 and 90 or p_lng not between -180 and 180) then v_gps_valid:=false; end if;
  if v_gps_valid then
    if v_target_lat is null or v_target_lng is null then raise exception 'The saved stop location is missing. Please request Customer Care assistance.'; end if;
    v_distance:=2*6371000*asin(sqrt(power(sin(radians(p_lat-v_target_lat)/2),2)+cos(radians(v_target_lat))*cos(radians(p_lat))*power(sin(radians(p_lng-v_target_lng)/2),2)));
    if v_distance>v_radius then v_gps_valid:=false; end if;
  end if;
  if not v_gps_valid then
    select id into v_exception_id from public.rider_location_exception_requests
    where task_id=p_task_id and order_id=p_order_id and rider_user_id=v_rider and action=p_action and status='authorized'
      and created_at>now()-interval '30 minutes' order by created_at desc limit 1 for update;
    if v_exception_id is null then
      if p_lat is not null and p_lng is not null and v_target_lat is not null and v_target_lng is not null then
        v_distance:=2*6371000*asin(sqrt(power(sin(radians(p_lat-v_target_lat)/2),2)+cos(radians(v_target_lat))*cos(radians(p_lat))*power(sin(radians(p_lng-v_target_lng)/2),2)));
        raise exception 'Location verification failed. Distance: %.0f m; required radius: %.0f m. Request Customer Care authorization.',coalesce(v_distance,0),v_radius;
      end if;
      raise exception 'GPS could not be verified. Request Customer Care authorization before continuing.';
    end if;
    update public.rider_location_exception_requests set status='consumed' where id=v_exception_id;
  else
    insert into public.rider_location_pings(task_id,rider_user_id,lat,lng,accuracy_m,created_at)
    values(p_task_id,v_rider,p_lat,p_lng,p_accuracy_m,p_captured_at);
  end if;

  if p_action='pickup' then select public.rider_pickup_stop(p_task_id,p_order_id) into v_result;
  elsif p_action='skip' then
    if nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'Please select a reason for skipping this package.'; end if;
    select public.rider_skip_stop(p_task_id,p_order_id,p_reason) into v_result;
  elsif p_action='return' then
    select public.rider_complete_stop(p_task_id,p_order_id,'returned',coalesce(p_reason,'Customer Care authorized return')) into v_result;
    if v_change_return_id is not null then update public.rider_delivery_change_requests set status='returned' where id=v_change_return_id; end if;
    if v_general_return_id is not null then update public.rider_return_requests set status='returned' where id=v_general_return_id; end if;
  else select public.rider_complete_stop(p_task_id,p_order_id,'delivered',coalesce(p_reason,'Delivered successfully')) into v_result;
  end if;

  if v_exception_id is null then
    select id into v_authorized_exception_id from public.rider_location_exception_requests
    where task_id=p_task_id and order_id=p_order_id and rider_user_id=v_rider and action=p_action and status='authorized'
      and created_at>now()-interval '30 minutes' order by created_at desc limit 1 for update;
    if v_authorized_exception_id is not null then
      update public.rider_location_exception_requests set status='consumed' where id=v_authorized_exception_id;
    end if;
  end if;

  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(p_task_id,v_rider,case when v_exception_id is null then 'location_verified_'||p_action else 'location_exception_authorized_'||p_action end,
    jsonb_build_object('order_id',p_order_id,'distance_m',case when v_gps_valid then round(v_distance::numeric,1) else null end,
      'geofence_m',v_radius,'accuracy_m',p_accuracy_m,'captured_at',p_captured_at,'exception_id',coalesce(v_exception_id,v_authorized_exception_id),
      'address_change_return_id',v_change_return_id,'return_request_id',v_general_return_id)::text);
  return jsonb_build_object('success',true,'action',p_action,'location_verified',v_gps_valid,'distance_m',case when v_gps_valid then round(v_distance::numeric,1) else null end,
    'geofence_m',v_radius,'exception_id',v_exception_id,'result',v_result);
end;
$function$


create or replace function public.rabta_record_rider_earning()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_rider uuid;
  v_task uuid;
  v_amount numeric;
  v_job public.rider_recovery_jobs%rowtype;
begin
  if new.status is distinct from 'delivered' or old.status is not distinct from 'delivered' then return new; end if;
  v_task:=new.rider_task_id;
  v_amount:=new.rider_pay;
  if v_task is null or coalesce(v_amount,0)<=0 then return new; end if;

  begin
    select * into v_job from public.rider_recovery_jobs
    where replacement_task_id=v_task and status in ('handed_over','completed')
    order by created_at desc limit 1;

    if found then
      v_rider:=v_job.replacement_rider_user_id;
      if v_job.original_rider_share+v_job.replacement_rider_share>v_amount
         or v_job.original_rider_share>=v_job.replacement_rider_share then
        raise exception 'Recovery earning split exceeds the approved Rider earning.';
      end if;

      insert into public.rider_earnings(
        rider_user_id,task_id,order_id,amount,currency,earning_type,status,idempotency_key
      )
      values(
        v_job.original_rider_user_id,v_job.original_task_id,new.id,
        v_job.original_rider_share,'KWD','delivery','unpaid','recovery-original:'||new.id::text
      )
      on conflict(idempotency_key) do nothing;

      insert into public.rider_earnings(
        rider_user_id,task_id,order_id,amount,currency,earning_type,status,idempotency_key
      )
      values(
        v_job.replacement_rider_user_id,v_task,new.id,
        v_job.replacement_rider_share,'KWD','delivery','unpaid','recovery-replacement:'||new.id::text
      )
      on conflict(idempotency_key) do nothing;

      if not exists(select 1 from public.rider_task_events
        where task_id=v_job.original_task_id and event_type='recovery_earnings_split_recorded'
          and event_note like '%'||v_job.id::text||'%') then
        insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
        values(v_job.original_task_id,v_job.original_rider_user_id,'recovery_earnings_split_recorded',
          jsonb_build_object('recovery_job_id',v_job.id,'order_id',new.id,
            'original_rider_share',v_job.original_rider_share,
            'replacement_rider_share',v_job.replacement_rider_share)::text),
          (v_task,v_job.replacement_rider_user_id,'recovery_earnings_split_recorded',
          jsonb_build_object('recovery_job_id',v_job.id,'order_id',new.id,
            'original_rider_share',v_job.original_rider_share,
            'replacement_rider_share',v_job.replacement_rider_share)::text);
      end if;

      update public.rider_recovery_jobs set status='completed',updated_at=now() where id=v_job.id;
    else
      select t.rider_user_id into v_rider from public.rider_tasks t where t.id=v_task;
      if v_rider is null then return new; end if;
      if not exists(select 1 from public.rider_earnings e where e.order_id=new.id) then
        insert into public.rider_earnings(
          rider_user_id,task_id,order_id,amount,currency,earning_type,status,idempotency_key
        )
        values(v_rider,v_task,new.id,v_amount,'KWD','delivery','unpaid','delivery:'||new.id::text)
        on conflict(idempotency_key) do nothing;
      end if;
    end if;
  exception when others then
    begin
      select t.rider_user_id into v_rider from public.rider_tasks t where t.id=v_task;
      insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
      values(v_task,v_rider,'earning_error',left(sqlerrm,300));
    exception when others then null;
    end;
  end;
  return new;
end;
$function$;

revoke all on function public.rabta_admin_create_recovery_job(uuid,numeric,numeric,text) from public,anon,authenticated;
grant execute on function public.rabta_admin_create_recovery_job(uuid,numeric,numeric,text) to authenticated;
revoke all on function public.rider_available_recovery_tasks() from public,anon,authenticated;
grant execute on function public.rider_available_recovery_tasks() to authenticated;
revoke all on function public.rider_accept_recovery_task(uuid) from public,anon,authenticated;
grant execute on function public.rider_accept_recovery_task(uuid) to authenticated;
revoke all on function public.rider_recovery_details_for_task(uuid) from public,anon,authenticated;
grant execute on function public.rider_recovery_details_for_task(uuid) to authenticated;
revoke all on function public.rider_confirm_recovery_handover(uuid) from public,anon,authenticated;
grant execute on function public.rider_confirm_recovery_handover(uuid) to authenticated;
