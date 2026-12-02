-- Customer Care approval for returns unrelated to address changes (e.g. customer unavailable).
create table if not exists public.rider_return_requests (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.rider_tasks(id) on delete cascade,
  order_id uuid not null references public.delivery_orders(id) on delete cascade,
  rider_user_id uuid not null references auth.users(id) on delete cascade,
  support_case_id uuid references public.admin_support_cases(id) on delete set null,
  reason text not null,
  task_status_before_review text not null,
  status text not null default 'pending' check (status in ('pending','authorized','rejected','returned')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);
create unique index if not exists rider_return_one_pending_per_order
  on public.rider_return_requests(order_id) where status in ('pending','authorized');
alter table public.rider_return_requests enable row level security;
revoke all on public.rider_return_requests from public,anon,authenticated;

create or replace function public.rider_request_return(p_task_id uuid,p_order_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
  v_rider uuid:=auth.uid(); v_task public.rider_tasks%rowtype; v_order public.delivery_orders%rowtype;
  v_case_id uuid; v_case_number text; v_request_id uuid; v_channels integer;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if p_reason not in ('customer_unavailable','customer_requested_return','customer_refused_delivery','unsafe_delivery_location','other') then
    raise exception 'Select a valid return reason.';
  end if;
  select * into v_task from public.rider_tasks where id=p_task_id and rider_user_id=v_rider for update;
  if not found or v_task.status not in ('picked_up','in_progress') then raise exception 'A return can only be requested during an active delivery.'; end if;
  select * into v_order from public.delivery_orders where id=p_order_id and rider_task_id=p_task_id;
  if not found then raise exception 'This order is not assigned to your active task.'; end if;
  if exists(select 1 from public.rider_return_requests where order_id=p_order_id and status in ('pending','authorized'))
     or exists(select 1 from public.rider_delivery_change_requests where order_id=p_order_id and status in ('pending','return_authorized')) then
    raise exception 'A return or address-change decision is already pending for this order.';
  end if;
  if p_reason='customer_unavailable' then
    select count(distinct channel) into v_channels from public.rider_contact_attempts
    where order_id=p_order_id and task_id=p_task_id and rider_user_id=v_rider
      and channel in ('call','whatsapp') and created_at>now()-interval '30 minutes';
    if coalesce(v_channels,0)<2 then raise exception 'For customer unavailability, record both a phone call and a WhatsApp contact attempt within the last 30 minutes before requesting a return.'; end if;
  end if;
  insert into public.admin_support_cases(category,priority,status,subject,description,order_id,rider_user_id,created_by)
  values('delivery',case when p_reason='unsafe_delivery_location' then 'urgent' else 'high' end,'open',
    'Rider return request requires Customer Care',
    jsonb_build_object('task_id',p_task_id,'order_id',p_order_id,'reason',p_reason,
      'contact_attempts_last_30m',coalesce(v_channels,0),
      'policy','Customer Care must authorize or reject. Rider cannot return until within the configured vendor pickup geofence.')::text,
    p_order_id,v_rider,v_rider) returning id,case_number into v_case_id,v_case_number;
  insert into public.rider_return_requests(task_id,order_id,rider_user_id,support_case_id,reason,task_status_before_review)
  values(p_task_id,p_order_id,v_rider,v_case_id,p_reason,v_task.status) returning id into v_request_id;
  update public.rider_tasks set status='review_required',updated_at=now() where id=p_task_id;
  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(p_task_id,v_rider,'return_requested',jsonb_build_object('request_id',v_request_id,'order_id',p_order_id,'reason',p_reason,'case_number',v_case_number)::text);
  return jsonb_build_object('success',true,'request_id',v_request_id,'case_number',v_case_number,'task_paused',true);
end;
$function$;

create or replace function public.rabta_admin_review_return_request(p_case_id uuid,p_decision text,p_note text default null)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_request public.rider_return_requests%rowtype;
begin
  if not public.rabta_admin_has_permission('support.manage') then raise exception 'Permission denied'; end if;
  if p_decision not in ('authorize_return','reject') then raise exception 'Invalid return decision.'; end if;
  select * into v_request from public.rider_return_requests where support_case_id=p_case_id for update;
  if not found or v_request.status<>'pending' then raise exception 'This return request is no longer pending.'; end if;
  if p_decision='authorize_return' then
    update public.rider_return_requests set status='authorized',reviewed_by=auth.uid(),reviewed_at=now(),review_note=coalesce(p_note,'Customer Care authorized return.') where id=v_request.id;
  else
    update public.rider_return_requests set status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),review_note=coalesce(p_note,'Customer Care rejected return.') where id=v_request.id;
  end if;
  update public.rider_tasks set status=v_request.task_status_before_review,updated_at=now() where id=v_request.task_id and status='review_required';
  update public.admin_support_cases set status='resolved',resolution_note=coalesce(p_note,p_decision),updated_at=now(),resolved_at=now() where id=p_case_id;
  perform public.rabta_admin_write_audit('rider.return_request_reviewed','rider_return_request',v_request.id::text,jsonb_build_object('decision',p_decision,'order_id',v_request.order_id,'reason',v_request.reason));
  return jsonb_build_object('success',true,'decision',p_decision,'order_id',v_request.order_id);
end;
$function$;

-- Extend the existing rider status RPC to expose return approval state.
create or replace function public.rider_delivery_change_status(p_task_id uuid,p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare
  v_rider uuid:=auth.uid();
  v_change public.rider_delivery_change_requests%rowtype;
  v_return public.rider_return_requests%rowtype;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if not exists(select 1 from public.rider_tasks where id=p_task_id and rider_user_id=v_rider) then raise exception 'This task does not belong to your account.'; end if;
  select * into v_change from public.rider_delivery_change_requests where task_id=p_task_id and order_id=p_order_id order by created_at desc limit 1;
  select * into v_return from public.rider_return_requests where task_id=p_task_id and order_id=p_order_id order by created_at desc limit 1;
  return jsonb_build_object(
    'status',coalesce(v_change.status,'none'),
    'review_note',v_change.review_note,
    'proposed_address',v_change.proposed_address,
    'proposed_lat',v_change.proposed_lat,
    'proposed_lng',v_change.proposed_lng,
    'return_status',coalesce(v_return.status,'none'),
    'return_reason',v_return.reason,
    'return_review_note',v_return.review_note
  );
end;
$function$;

-- Extend the verified return gate to accept either address-change or general Care authorization.
create or replace function public.rider_verified_stop_action(
  p_task_id uuid,p_order_id uuid,p_action text,p_lat double precision,p_lng double precision,
  p_accuracy_m numeric,p_captured_at timestamptz,p_reason text default null
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
  v_rider uuid:=auth.uid(); v_task public.rider_tasks%rowtype; v_order public.delivery_orders%rowtype;
  v_target_lat double precision; v_target_lng double precision; v_radius numeric; v_max_accuracy numeric;
  v_distance double precision; v_result jsonb; v_change_return_id uuid; v_general_return_id uuid;
  v_exception_id uuid; v_gps_valid boolean:=true;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if p_action not in ('pickup','skip','deliver','return') then raise exception 'Unsupported location-verified action.'; end if;
  select * into v_task from public.rider_tasks where id=p_task_id and rider_user_id=v_rider for update;
  if not found then raise exception 'This task does not belong to your account.'; end if;
  select * into v_order from public.delivery_orders where id=p_order_id and rider_task_id=p_task_id;
  if not found then raise exception 'This order is not assigned to this task.'; end if;

  if p_action in ('pickup','skip') then
    if v_task.status<>'accepted' then raise exception 'Pickup actions are not available in this task state.'; end if;
    v_target_lat:=v_order.pickup_lat;v_target_lng:=v_order.pickup_lng;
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

  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(p_task_id,v_rider,case when v_exception_id is null then 'location_verified_'||p_action else 'location_exception_authorized_'||p_action end,
    jsonb_build_object('order_id',p_order_id,'distance_m',case when v_gps_valid then round(v_distance::numeric,1) else null end,
      'geofence_m',v_radius,'accuracy_m',p_accuracy_m,'captured_at',p_captured_at,'exception_id',v_exception_id,
      'address_change_return_id',v_change_return_id,'return_request_id',v_general_return_id)::text);
  return jsonb_build_object('success',true,'action',p_action,'location_verified',v_gps_valid,'distance_m',case when v_gps_valid then round(v_distance::numeric,1) else null end,
    'geofence_m',v_radius,'exception_id',v_exception_id,'result',v_result);
end;
$function$;

revoke all on function public.rider_request_return(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.rabta_admin_review_return_request(uuid,text,text) from public,anon,authenticated;
revoke all on function public.rider_delivery_change_status(uuid,uuid) from public,anon,authenticated;
revoke all on function public.rider_verified_stop_action(uuid,uuid,text,double precision,double precision,numeric,timestamptz,text) from public,anon,authenticated;
grant execute on function public.rider_request_return(uuid,uuid,text) to authenticated;
grant execute on function public.rabta_admin_review_return_request(uuid,text,text) to authenticated;
grant execute on function public.rider_delivery_change_status(uuid,uuid) to authenticated;
grant execute on function public.rider_verified_stop_action(uuid,uuid,text,double precision,double precision,numeric,timestamptz,text) to authenticated;
