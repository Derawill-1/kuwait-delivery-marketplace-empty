-- Keep location-exception authorization aligned with the server-enforced
-- vendor-stage skip reasons so an authorized retry cannot fail on a stale reason.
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
  if p_action='skip' and trim(coalesce(p_reason,'')) not in ('Customer already picked up order','Item unavailable','Vendor does not want to prepare order') then
    raise exception 'Select one of the available vendor-stage dispute reasons.';
  end if;
  if nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'Please describe the location problem.'; end if;
  select * into v_task from public.rider_tasks where id=p_task_id and rider_user_id=v_rider for update;
  if not found or v_task.status not in ('accepted','picked_up','in_progress') then raise exception 'This task cannot accept a location exception request.'; end if;
  select * into v_order from public.delivery_orders where id=p_order_id and rider_task_id=p_task_id;
  if not found then raise exception 'This order is not assigned to your active task.'; end if;
  if p_action in ('deliver','return') and not exists(select 1 from public.rider_task_orders where task_id=p_task_id and order_id=p_order_id and stop_status='picked_up') then raise exception 'Only a picked-up package can be delivered or returned.'; end if;
  if p_action in ('pickup','skip') and not exists(select 1 from public.rider_task_orders where task_id=p_task_id and order_id=p_order_id and stop_status='pending') then raise exception 'This package is not awaiting pickup.'; end if;
  update public.rider_location_exception_requests set status='rejected',review_note='Authorization expired before use.' where task_id=p_task_id and order_id=p_order_id and action=p_action and status='authorized' and created_at<=now()-interval '30 minutes';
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

revoke all on function public.rider_request_location_exception(uuid,uuid,text,text,double precision,double precision,numeric) from public,anon;
grant execute on function public.rider_request_location_exception(uuid,uuid,text,text,double precision,double precision,numeric) to authenticated;
