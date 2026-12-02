-- Customer Care controlled delivery-address changes and return authorization.
create table if not exists public.rider_delivery_change_requests (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.rider_tasks(id) on delete cascade,
  order_id uuid not null references public.delivery_orders(id) on delete cascade,
  rider_user_id uuid not null references auth.users(id) on delete cascade,
  support_case_id uuid references public.admin_support_cases(id) on delete set null,
  original_lat double precision not null,
  original_lng double precision not null,
  proposed_address text not null,
  proposed_lat double precision not null,
  proposed_lng double precision not null,
  distance_m numeric not null,
  approval_level text not null check (approval_level in ('normal_customer_care','customer_care_approval','escalated_approval')),
  task_status_before_review text not null,
  status text not null default 'pending' check (status in ('pending','approved_new_address','return_authorized','rejected','returned')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);
create unique index if not exists rider_delivery_change_one_pending_per_order
  on public.rider_delivery_change_requests(order_id) where status in ('pending','return_authorized');
alter table public.rider_delivery_change_requests enable row level security;
revoke all on public.rider_delivery_change_requests from public,anon,authenticated;

create or replace function public.rider_request_address_change(
  p_task_id uuid,p_order_id uuid,p_proposed_address text,p_proposed_lat double precision,p_proposed_lng double precision
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_rider uuid:=auth.uid();
  v_task public.rider_tasks%rowtype;
  v_order public.delivery_orders%rowtype;
  v_distance double precision;
  v_level text;
  v_priority text;
  v_case_id uuid;
  v_case_number text;
  v_request_id uuid;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if nullif(trim(coalesce(p_proposed_address,'')),'') is null then raise exception 'Enter the customer''s new delivery address.'; end if;
  if p_proposed_lat is null or p_proposed_lng is null or p_proposed_lat not between -90 and 90 or p_proposed_lng not between -180 and 180 then raise exception 'Pin the new customer address on the map.'; end if;
  select * into v_task from public.rider_tasks where id=p_task_id and rider_user_id=v_rider for update;
  if not found or v_task.status not in ('picked_up','in_progress') then raise exception 'Address changes can only be requested during an active delivery.'; end if;
  select * into v_order from public.delivery_orders where id=p_order_id and rider_task_id=p_task_id;
  if not found or v_order.delivery_lat is null or v_order.delivery_lng is null then raise exception 'The original customer delivery pin is unavailable.'; end if;
  if exists(select 1 from public.rider_delivery_change_requests where order_id=p_order_id and status in ('pending','return_authorized')) then raise exception 'An address change or return decision is already pending for this order.'; end if;
  v_distance:=2*6371000*asin(sqrt(power(sin(radians(p_proposed_lat-v_order.delivery_lat)/2),2)+cos(radians(v_order.delivery_lat))*cos(radians(p_proposed_lat))*power(sin(radians(p_proposed_lng-v_order.delivery_lng)/2),2)));
  if v_distance>2000 then v_level:='escalated_approval';v_priority:='urgent';
  elsif v_distance>1000 then v_level:='customer_care_approval';v_priority:='high';
  else v_level:='normal_customer_care';v_priority:='normal'; end if;

  insert into public.admin_support_cases(category,priority,status,subject,description,order_id,rider_user_id,created_by)
  values('delivery',v_priority,'open','Rider customer address change request',
    jsonb_build_object('task_id',p_task_id,'order_id',p_order_id,'original_address',v_order.delivery_address,
      'original_lat',v_order.delivery_lat,'original_lng',v_order.delivery_lng,'proposed_address',trim(p_proposed_address),
      'proposed_lat',p_proposed_lat,'proposed_lng',p_proposed_lng,'distance_m',round(v_distance::numeric,1),
      'approval_level',v_level,'policy','0-1 km: normal Customer Care review; >1-2 km: Customer Care approval; >2 km: escalated approval. Care must choose approve_new_address or authorize_return.')::text,
    p_order_id,v_rider,v_rider) returning id,case_number into v_case_id,v_case_number;

  insert into public.rider_delivery_change_requests(task_id,order_id,rider_user_id,support_case_id,
    original_lat,original_lng,proposed_address,proposed_lat,proposed_lng,distance_m,approval_level,task_status_before_review)
  values(p_task_id,p_order_id,v_rider,v_case_id,v_order.delivery_lat,v_order.delivery_lng,
    trim(p_proposed_address),p_proposed_lat,p_proposed_lng,round(v_distance::numeric,1),v_level,v_task.status)
  returning id into v_request_id;

  update public.rider_tasks set status='review_required',updated_at=now() where id=p_task_id;
  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(p_task_id,v_rider,'customer_address_change_requested',
    jsonb_build_object('order_id',p_order_id,'request_id',v_request_id,'distance_m',round(v_distance::numeric,1),'approval_level',v_level,'case_number',v_case_number)::text);

  return jsonb_build_object('success',true,'request_id',v_request_id,'case_number',v_case_number,
    'distance_m',round(v_distance::numeric,1),'approval_level',v_level,'task_paused',true);
end;
$function$;

create or replace function public.rabta_admin_review_delivery_change(
  p_case_id uuid,p_decision text,p_note text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_request public.rider_delivery_change_requests%rowtype;
  v_staff public.admin_staff%rowtype;
begin
  if not public.rabta_admin_has_permission('support.manage') then raise exception 'Permission denied'; end if;
  if p_decision not in ('approve_new_address','authorize_return','reject') then raise exception 'Invalid address-change decision.'; end if;
  select * into v_request from public.rider_delivery_change_requests where support_case_id=p_case_id for update;
  if not found or v_request.status<>'pending' then raise exception 'This address-change request is no longer pending.'; end if;
  select * into v_staff from public.admin_staff where user_id=auth.uid() and is_active=true;
  if v_request.approval_level='escalated_approval' and (not found or v_staff.role_key not in ('owner','system_admin')) then
    raise exception 'This address change exceeds 2 km and requires escalated approval by the Platform Owner or System Admin.';
  end if;
  if p_decision='approve_new_address' then
    update public.delivery_orders set delivery_address=v_request.proposed_address,delivery_lat=v_request.proposed_lat,delivery_lng=v_request.proposed_lng,updated_at=now()
      where id=v_request.order_id;
    update public.rider_delivery_change_requests set status='approved_new_address',reviewed_by=auth.uid(),reviewed_at=now(),review_note=p_note where id=v_request.id;
    update public.rider_tasks set status=v_request.task_status_before_review,updated_at=now() where id=v_request.task_id and status='review_required';
  elsif p_decision='authorize_return' then
    update public.rider_delivery_change_requests set status='return_authorized',reviewed_by=auth.uid(),reviewed_at=now(),review_note=p_note where id=v_request.id;
    update public.rider_tasks set status=v_request.task_status_before_review,updated_at=now() where id=v_request.task_id and status='review_required';
  else
    update public.rider_delivery_change_requests set status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),review_note=p_note where id=v_request.id;
    update public.rider_tasks set status=v_request.task_status_before_review,updated_at=now() where id=v_request.task_id and status='review_required';
  end if;
  update public.admin_support_cases set status='resolved',resolution_note=coalesce(p_note,p_decision),updated_at=now(),resolved_at=now() where id=p_case_id;
  perform public.rabta_admin_write_audit('rider.address_change_reviewed','rider_delivery_change_request',v_request.id::text,
    jsonb_build_object('decision',p_decision,'distance_m',v_request.distance_m,'approval_level',v_request.approval_level,'order_id',v_request.order_id));
  return jsonb_build_object('success',true,'decision',p_decision,'order_id',v_request.order_id);
end;
$function$;

create or replace function public.rider_delivery_change_status(p_task_id uuid,p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare v_rider uuid:=auth.uid(); v_request public.rider_delivery_change_requests%rowtype;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if not exists(select 1 from public.rider_tasks where id=p_task_id and rider_user_id=v_rider) then raise exception 'This task does not belong to your account.'; end if;
  select * into v_request from public.rider_delivery_change_requests where task_id=p_task_id and order_id=p_order_id order by created_at desc limit 1;
  if not found then return jsonb_build_object('status','none'); end if;
  return jsonb_build_object('status',v_request.status,'review_note',v_request.review_note,'proposed_address',v_request.proposed_address,'proposed_lat',v_request.proposed_lat,'proposed_lng',v_request.proposed_lng);
end;
$function$;

revoke all on function public.rider_request_address_change(uuid,uuid,text,double precision,double precision) from public,anon,authenticated;
revoke all on function public.rabta_admin_review_delivery_change(uuid,text,text) from public,anon,authenticated;
revoke all on function public.rider_delivery_change_status(uuid,uuid) from public,anon,authenticated;
grant execute on function public.rider_request_address_change(uuid,uuid,text,double precision,double precision) to authenticated;
grant execute on function public.rabta_admin_review_delivery_change(uuid,text,text) to authenticated;
grant execute on function public.rider_delivery_change_status(uuid,uuid) to authenticated;

-- Extend the verified action gate to support Care-authorized returns at the vendor.
create or replace function public.rider_verified_stop_action(
  p_task_id uuid,p_order_id uuid,p_action text,p_lat double precision,p_lng double precision,
  p_accuracy_m numeric,p_captured_at timestamptz,p_reason text default null
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare
  v_rider uuid:=auth.uid(); v_task public.rider_tasks%rowtype; v_order public.delivery_orders%rowtype;
  v_target_lat double precision; v_target_lng double precision; v_radius numeric; v_max_accuracy numeric;
  v_distance double precision; v_result jsonb; v_return_request uuid;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if p_action not in ('pickup','skip','deliver','return') then raise exception 'Unsupported location-verified action.'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'A valid live GPS location is required.'; end if;
  if p_accuracy_m is null or p_accuracy_m<=0 then raise exception 'GPS accuracy is unavailable.'; end if;
  if p_captured_at is null or p_captured_at<now()-interval '60 seconds' or p_captured_at>now()+interval '5 seconds' then raise exception 'GPS reading is stale. Please refresh your location.'; end if;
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
    select id into v_return_request from public.rider_delivery_change_requests where task_id=p_task_id and order_id=p_order_id and status='return_authorized' order by created_at desc limit 1;
    if v_return_request is null then raise exception 'Customer Care has not authorized this return.'; end if;
    v_target_lat:=v_order.pickup_lat;v_target_lng:=v_order.pickup_lng;
    select coalesce((setting_value #>> '{}')::numeric,100) into v_radius from public.platform_settings where setting_key='rider_pickup_geofence_m';
    v_radius:=coalesce(v_radius,100);
  else
    if v_task.status not in ('picked_up','in_progress') then raise exception 'Delivery actions are not available in this task state.'; end if;
    if exists(select 1 from public.rider_delivery_change_requests where task_id=p_task_id and order_id=p_order_id and status='return_authorized') then raise exception 'Customer Care has authorized a return. Return this package to the vendor instead of delivering it.'; end if;
    v_target_lat:=v_order.delivery_lat;v_target_lng:=v_order.delivery_lng;
    select coalesce((setting_value #>> '{}')::numeric,100) into v_radius from public.platform_settings where setting_key='rider_delivery_geofence_m';
    v_radius:=coalesce(v_radius,100);
  end if;
  select coalesce((setting_value #>> '{}')::numeric,50) into v_max_accuracy from public.platform_settings where setting_key='rider_location_max_accuracy_m';
  v_max_accuracy:=coalesce(v_max_accuracy,50);
  if p_accuracy_m>v_max_accuracy then raise exception 'GPS accuracy is too low (%.0f m). Move to a clearer area and retry, or request Customer Care assistance.',p_accuracy_m; end if;
  if v_target_lat is null or v_target_lng is null then raise exception 'The saved stop location is missing. Please request Customer Care assistance.'; end if;
  v_distance:=2*6371000*asin(sqrt(power(sin(radians(p_lat-v_target_lat)/2),2)+cos(radians(v_target_lat))*cos(radians(p_lat))*power(sin(radians(p_lng-v_target_lng)/2),2)));
  if v_distance>v_radius then raise exception 'You are %.0f metres from the stop. You must be within %.0f metres to continue.',v_distance,v_radius; end if;
  insert into public.rider_location_pings(task_id,rider_user_id,lat,lng,accuracy_m,created_at) values(p_task_id,v_rider,p_lat,p_lng,p_accuracy_m,p_captured_at);
  if p_action='pickup' then select public.rider_pickup_stop(p_task_id,p_order_id) into v_result;
  elsif p_action='skip' then
    if nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'Please select a reason for skipping this package.'; end if;
    select public.rider_skip_stop(p_task_id,p_order_id,p_reason) into v_result;
  elsif p_action='return' then
    select public.rider_complete_stop(p_task_id,p_order_id,'returned',coalesce(p_reason,'Customer Care authorized return')) into v_result;
    update public.rider_delivery_change_requests set status='returned' where id=v_return_request;
  else select public.rider_complete_stop(p_task_id,p_order_id,'delivered',coalesce(p_reason,'Delivered successfully')) into v_result;
  end if;
  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(p_task_id,v_rider,'location_verified_'||p_action,jsonb_build_object('order_id',p_order_id,'distance_m',round(v_distance::numeric,1),'geofence_m',v_radius,'accuracy_m',p_accuracy_m,'captured_at',p_captured_at)::text);
  return jsonb_build_object('success',true,'action',p_action,'distance_m',round(v_distance::numeric,1),'geofence_m',v_radius,'result',v_result);
end;
$function$;
revoke all on function public.rider_verified_stop_action(uuid,uuid,text,double precision,double precision,numeric,timestamptz,text) from public,anon,authenticated;
grant execute on function public.rider_verified_stop_action(uuid,uuid,text,double precision,double precision,numeric,timestamptz,text) to authenticated;
