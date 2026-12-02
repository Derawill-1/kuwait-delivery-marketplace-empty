-- Tighten return/address-change requests to valid stop states and prevent conflicting review requests.
CREATE OR REPLACE FUNCTION public.rider_request_address_change(p_task_id uuid, p_order_id uuid, p_proposed_address text, p_proposed_lat double precision, p_proposed_lng double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if not exists(select 1 from public.rider_task_orders where task_id=p_task_id and order_id=p_order_id and stop_status='picked_up') then raise exception 'Address changes can only be requested for a package already picked up.'; end if;
  if exists(select 1 from public.rider_delivery_change_requests where order_id=p_order_id and status in ('pending','return_authorized')) or exists(select 1 from public.rider_return_requests where order_id=p_order_id and status in ('pending','authorized')) then raise exception 'An address change or return decision is already pending for this order.'; end if;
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
$function$
;

CREATE OR REPLACE FUNCTION public.rider_request_location_exception(p_task_id uuid, p_order_id uuid, p_action text, p_reason text, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_accuracy_m numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rider uuid:=auth.uid(); v_task public.rider_tasks%rowtype; v_order public.delivery_orders%rowtype;
  v_case_id uuid; v_case_number text; v_request_id uuid;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if p_action not in ('pickup','deliver','skip','return') then raise exception 'Unsupported exception type.'; end if;
  if nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'Please describe the location problem.'; end if;
  select * into v_task from public.rider_tasks where id=p_task_id and rider_user_id=v_rider for update;
  if not found or v_task.status not in ('accepted','picked_up','in_progress') then raise exception 'This task cannot accept a location exception request.'; end if;
  select * into v_order from public.delivery_orders where id=p_order_id and rider_task_id=p_task_id;
  if not found then raise exception 'This order is not assigned to your active task.'; end if;
  if p_action in ('deliver','return') and not exists(select 1 from public.rider_task_orders where task_id=p_task_id and order_id=p_order_id and stop_status='picked_up') then raise exception 'Only a picked-up package can be delivered or returned.'; end if;
  if p_action in ('pickup','skip') and not exists(select 1 from public.rider_task_orders where task_id=p_task_id and order_id=p_order_id and stop_status='pending') then raise exception 'This package is not awaiting pickup.'; end if;
  if exists(select 1 from public.rider_location_exception_requests where task_id=p_task_id and order_id=p_order_id and action=p_action and status in ('pending','authorized')) then
    raise exception 'A Customer Care location exception is already pending or authorized for this action.';
  end if;
  if p_action='return' and not (exists(select 1 from public.rider_delivery_change_requests where task_id=p_task_id and order_id=p_order_id and status='return_authorized') or exists(select 1 from public.rider_return_requests where task_id=p_task_id and order_id=p_order_id and status='authorized')) then
    raise exception 'Customer Care has not authorized this return.';
  end if;
  insert into public.admin_support_cases(category,priority,status,subject,description,order_id,rider_user_id,created_by)
  values('delivery','high','open','Rider location verification requires Customer Care',
    left(jsonb_build_object('task_id',p_task_id,'order_id',p_order_id,'action',p_action,'reason',trim(p_reason),
      'reported_lat',p_lat,'reported_lng',p_lng,'accuracy_m',p_accuracy_m,
      'policy','Customer Care may authorize one critical action once. No automatic GPS bypass is permitted.')::text,4000),
    p_order_id,v_rider,v_rider) returning id,case_number into v_case_id,v_case_number;
  insert into public.rider_location_exception_requests(task_id,order_id,rider_user_id,support_case_id,action,reason,
    reported_lat,reported_lng,accuracy_m,task_status_before_review)
  values(p_task_id,p_order_id,v_rider,v_case_id,p_action,trim(p_reason),p_lat,p_lng,p_accuracy_m,v_task.status)
  returning id into v_request_id;
  update public.rider_tasks set status='review_required',updated_at=now() where id=p_task_id;
  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(p_task_id,v_rider,'location_exception_requested',jsonb_build_object('request_id',v_request_id,'order_id',p_order_id,'action',p_action,'case_number',v_case_number)::text);
  return jsonb_build_object('success',true,'request_id',v_request_id,'case_number',v_case_number,'task_paused',true,'requires_customer_care',true);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.rider_request_return(p_task_id uuid, p_order_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if not exists(select 1 from public.rider_task_orders where task_id=p_task_id and order_id=p_order_id and stop_status='picked_up') then raise exception 'Only a picked-up package can be returned.'; end if;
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
$function$
;
