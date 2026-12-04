-- Recovery pickup GPS must use the approved Rider-to-Rider handover pin,
-- not the vendor's original pickup coordinates. Customer delivery still uses
-- the original order destination.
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
  if v_task.task_type='recovery' and p_action='skip' then
    raise exception 'A recovery package cannot be skipped as a vendor dispute. Contact Customer Care for assistance.';
  end if;
  select * into v_order from public.delivery_orders where id=p_order_id and rider_task_id=p_task_id;
  if not found then raise exception 'This order is not assigned to this task.'; end if;

  if p_action in ('pickup','skip') then
    if v_task.status<>'accepted' then raise exception 'Pickup actions are not available in this task state.'; end if;
    v_target_lat:=v_order.pickup_lat;v_target_lng:=v_order.pickup_lng;
    if p_action='pickup' and v_task.task_type='recovery' then
      select j.pickup_lat,j.pickup_lng into v_target_lat,v_target_lng
      from public.rider_recovery_jobs j
      where j.replacement_task_id=p_task_id and j.status in ('assigned','handed_over')
      order by j.created_at desc limit 1;
      if not found or v_target_lat is null or v_target_lng is null then
        raise exception 'The approved recovery handover location is unavailable. Contact Customer Care.';
      end if;
    end if;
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
;
revoke all on function public.rider_verified_stop_action(uuid,uuid,text,double precision,double precision,numeric,timestamp with time zone,text) from public,anon;
grant execute on function public.rider_verified_stop_action(uuid,uuid,text,double precision,double precision,numeric,timestamp with time zone,text) to authenticated;
