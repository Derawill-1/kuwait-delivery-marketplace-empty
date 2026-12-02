-- Enforce server-side GPS checks for rider pickup, skip and delivery completion.
-- Initial radii are configurable through the existing platform_settings controls.
insert into public.platform_settings (setting_key, setting_value, description)
values
  ('rider_pickup_geofence_m', '100'::jsonb, 'Maximum rider distance in metres from the vendor pickup pin to confirm pickup or skip a pickup.'),
  ('rider_delivery_geofence_m', '100'::jsonb, 'Maximum rider distance in metres from the customer delivery pin to confirm delivery.'),
  ('rider_location_max_accuracy_m', '50'::jsonb, 'Maximum accepted GPS accuracy in metres for rider location-verified actions.')
on conflict (setting_key) do nothing;

create or replace function public.rider_verified_stop_action(
  p_task_id uuid,
  p_order_id uuid,
  p_action text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m numeric,
  p_captured_at timestamptz,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rider uuid := auth.uid();
  v_task public.rider_tasks%rowtype;
  v_order public.delivery_orders%rowtype;
  v_target_lat double precision;
  v_target_lng double precision;
  v_radius numeric;
  v_max_accuracy numeric;
  v_distance_m double precision;
  v_result jsonb;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if p_action not in ('pickup','skip','deliver') then raise exception 'Unsupported location-verified action.'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'A valid live GPS location is required.';
  end if;
  if p_accuracy_m is null or p_accuracy_m <= 0 then raise exception 'GPS accuracy is unavailable.'; end if;
  if p_captured_at is null or p_captured_at < now() - interval '60 seconds' or p_captured_at > now() + interval '5 seconds' then
    raise exception 'GPS reading is stale. Please refresh your location.';
  end if;

  select * into v_task from public.rider_tasks
  where id = p_task_id and rider_user_id = v_rider for update;
  if not found then raise exception 'This task does not belong to your account.'; end if;

  select * into v_order from public.delivery_orders
  where id = p_order_id and rider_task_id = p_task_id;
  if not found then raise exception 'This order is not assigned to this task.'; end if;

  if p_action in ('pickup','skip') then
    if v_task.status <> 'accepted' then raise exception 'Pickup actions are not available in this task state.'; end if;
    v_target_lat := v_order.pickup_lat;
    v_target_lng := v_order.pickup_lng;
    select coalesce((setting_value #>> '{}')::numeric,100) into v_radius
    from public.platform_settings where setting_key='rider_pickup_geofence_m';
    v_radius := coalesce(v_radius,100);
  else
    if v_task.status not in ('picked_up','in_progress') then raise exception 'Delivery actions are not available in this task state.'; end if;
    v_target_lat := v_order.delivery_lat;
    v_target_lng := v_order.delivery_lng;
    select coalesce((setting_value #>> '{}')::numeric,100) into v_radius
    from public.platform_settings where setting_key='rider_delivery_geofence_m';
    v_radius := coalesce(v_radius,100);
  end if;

  select coalesce((setting_value #>> '{}')::numeric,50) into v_max_accuracy
  from public.platform_settings where setting_key='rider_location_max_accuracy_m';
  v_max_accuracy := coalesce(v_max_accuracy,50);
  if p_accuracy_m > v_max_accuracy then
    raise exception 'GPS accuracy is too low (%.0f m). Move to a clearer area and retry, or request Customer Care assistance.', p_accuracy_m;
  end if;
  if v_target_lat is null or v_target_lng is null then
    raise exception 'The saved location for this stop is missing. Please request Customer Care assistance.';
  end if;

  v_distance_m := 2 * 6371000 * asin(sqrt(
    power(sin(radians(p_lat-v_target_lat)/2),2) +
    cos(radians(v_target_lat))*cos(radians(p_lat))*power(sin(radians(p_lng-v_target_lng)/2),2)
  ));
  if v_distance_m > v_radius then
    raise exception 'You are %.0f metres from the stop. You must be within %.0f metres to continue.', v_distance_m, v_radius;
  end if;

  insert into public.rider_location_pings(task_id,rider_user_id,lat,lng,accuracy_m,created_at)
  values(p_task_id,v_rider,p_lat,p_lng,p_accuracy_m,p_captured_at);

  if p_action='pickup' then
    select public.rider_pickup_stop(p_task_id,p_order_id) into v_result;
  elsif p_action='skip' then
    if nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'Please select a reason for skipping this package.'; end if;
    select public.rider_skip_stop(p_task_id,p_order_id,p_reason) into v_result;
  else
    select public.rider_complete_stop(p_task_id,p_order_id,'delivered',coalesce(p_reason,'Delivered successfully')) into v_result;
  end if;

  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(p_task_id,v_rider,'location_verified_'||p_action,
    jsonb_build_object('order_id',p_order_id,'distance_m',round(v_distance_m::numeric,1),
      'geofence_m',v_radius,'accuracy_m',p_accuracy_m,'captured_at',p_captured_at)::text);

  return jsonb_build_object('success',true,'action',p_action,'distance_m',round(v_distance_m::numeric,1),
    'geofence_m',v_radius,'result',v_result);
end;
$function$;

create or replace function public.rider_request_location_exception(
  p_task_id uuid,
  p_order_id uuid,
  p_action text,
  p_reason text,
  p_lat double precision default null,
  p_lng double precision default null,
  p_accuracy_m numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rider uuid := auth.uid();
  v_order public.delivery_orders%rowtype;
  v_case_id uuid;
  v_case_number text;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if p_action not in ('pickup','deliver','skip','address_change') then raise exception 'Unsupported exception type.'; end if;
  if nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'Please describe the location problem.'; end if;
  select * into v_order from public.delivery_orders
  where id=p_order_id and rider_task_id=p_task_id;
  if not found then raise exception 'This order is not assigned to your active task.'; end if;

  perform public.rider_task_action(p_task_id,'request_reassignment',
    left('Location verification exception ('||p_action||'): '||trim(p_reason),500));

  insert into public.admin_support_cases(category,priority,status,subject,description,order_id,rider_user_id,created_by)
  values('delivery','high','open','Rider location verification requires Customer Care',
    left(jsonb_build_object('task_id',p_task_id,'order_id',p_order_id,'action',p_action,
      'reason',trim(p_reason),'reported_lat',p_lat,'reported_lng',p_lng,'accuracy_m',p_accuracy_m,
      'policy','Customer Care must explicitly authorize any exception; no automatic GPS bypass.')::text,4000),
    p_order_id,v_rider,v_rider)
  returning id,case_number into v_case_id,v_case_number;

  return jsonb_build_object('success',true,'case_id',v_case_id,'case_number',v_case_number,
    'task_paused',true,'requires_customer_care',true);
end;
$function$;

-- Prevent direct calls from bypassing the location-verification wrapper.
revoke all on function public.rider_pickup_stop(uuid,uuid) from public, anon, authenticated;
revoke all on function public.rider_skip_stop(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.rider_complete_stop(uuid,uuid,text,text) from public, anon, authenticated;
revoke all on function public.rider_verified_stop_action(uuid,uuid,text,double precision,double precision,numeric,timestamptz,text) from public, anon, authenticated;
revoke all on function public.rider_request_location_exception(uuid,uuid,text,text,double precision,double precision,numeric) from public, anon, authenticated;

grant execute on function public.rider_verified_stop_action(uuid,uuid,text,double precision,double precision,numeric,timestamptz,text) to authenticated;
grant execute on function public.rider_request_location_exception(uuid,uuid,text,text,double precision,double precision,numeric) to authenticated;
