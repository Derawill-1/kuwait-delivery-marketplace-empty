-- Allow riders to request Customer Care help if a Care-authorized return cannot be location-verified.
CREATE OR REPLACE FUNCTION public.rider_request_location_exception(p_task_id uuid, p_order_id uuid, p_action text, p_reason text, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_accuracy_m numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rider uuid:=auth.uid(); v_order public.delivery_orders%rowtype; v_case_id uuid; v_case_number text;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if p_action not in ('pickup','deliver','skip','return','address_change') then raise exception 'Unsupported exception type.'; end if;
  if nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'Please describe the location problem.'; end if;
  select * into v_order from public.delivery_orders where id=p_order_id and rider_task_id=p_task_id;
  if not found then raise exception 'This order is not assigned to your active task.'; end if;
  perform public.rider_task_action(p_task_id,'request_reassignment',left('Location verification exception ('||p_action||'): '||trim(p_reason),500));
  insert into public.admin_support_cases(category,priority,status,subject,description,order_id,rider_user_id,created_by)
  values('delivery','high','open','Rider location verification requires Customer Care',
    left(jsonb_build_object('task_id',p_task_id,'order_id',p_order_id,'action',p_action,'reason',trim(p_reason),'reported_lat',p_lat,'reported_lng',p_lng,'accuracy_m',p_accuracy_m,'policy','Customer Care must explicitly authorize any exception; no automatic GPS bypass.')::text,4000),
    p_order_id,v_rider,v_rider) returning id,case_number into v_case_id,v_case_number;
  return jsonb_build_object('success',true,'case_id',v_case_id,'case_number',v_case_number,'task_paused',true,'requires_customer_care',true);
end;
$function$

