-- Expand customer-stage return reasons while retaining the call + WhatsApp evidence rule.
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
  if p_reason not in ('customer_unavailable','customer_not_answering','customer_wrong_contact_number','customer_requested_return','customer_refused_delivery','unsafe_delivery_location','other') then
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
  if p_reason in ('customer_unavailable','customer_not_answering','customer_wrong_contact_number') then
    select count(distinct channel) into v_channels from public.rider_contact_attempts
    where order_id=p_order_id and task_id=p_task_id and rider_user_id=v_rider
      and channel in ('call','whatsapp') and created_at>now()-interval '30 minutes';
    if coalesce(v_channels,0)<2 then raise exception 'For customer unavailability, non-response, or an incorrect contact number, record both a phone call and a WhatsApp contact attempt within the last 30 minutes before requesting a return.'; end if;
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

revoke all on function public.rider_request_return(uuid,uuid,text) from public,anon;
grant execute on function public.rider_request_return(uuid,uuid,text) to authenticated;
