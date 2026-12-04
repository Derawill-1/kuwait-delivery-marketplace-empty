-- Restore a Rider's task after either decision on a GPS exception request.
-- Previously the rejection branch resolved the support case but left the task
-- in review_required, preventing the Rider from continuing after a rejected request.
create or replace function public.rabta_admin_review_location_exception(
  p_case_id uuid,p_decision text,p_note text default null
) returns jsonb
language plpgsql security definer set search_path=''
as $function$
declare
  v_request public.rider_location_exception_requests%rowtype;
  v_note text;
begin
  if not public.rabta_admin_has_permission('support.manage') then
    raise exception 'Permission denied';
  end if;
  if p_decision not in ('authorize_once','reject') then
    raise exception 'Invalid location exception decision.';
  end if;

  select * into v_request
  from public.rider_location_exception_requests
  where support_case_id=p_case_id
  for update;

  if not found or v_request.status<>'pending' then
    raise exception 'This location exception is no longer pending.';
  end if;

  v_note:=coalesce(nullif(trim(p_note),''),case
    when p_decision='authorize_once' then 'One-time action authorized by Customer Care.'
    else 'Location exception rejected.'
  end);

  update public.rider_location_exception_requests
  set status=case when p_decision='authorize_once' then 'authorized' else 'rejected' end,
      reviewed_by=auth.uid(),
      reviewed_at=now(),
      review_note=v_note
  where id=v_request.id;

  -- Both outcomes release the paused task back to its exact pre-review state.
  update public.rider_tasks
  set status=v_request.task_status_before_review,updated_at=now()
  where id=v_request.task_id and status='review_required';

  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(
    v_request.task_id,
    v_request.rider_user_id,
    case when p_decision='authorize_once' then 'location_exception_authorized' else 'location_exception_rejected' end,
    jsonb_build_object(
      'request_id',v_request.id,
      'order_id',v_request.order_id,
      'action',v_request.action,
      'decision',p_decision,
      'review_note',v_note,
      'reviewed_by',auth.uid()
    )::text
  );

  update public.admin_support_cases
  set status='resolved',
      resolution_note=v_note,
      updated_at=now(),
      resolved_at=now()
  where id=p_case_id;

  perform public.rabta_admin_write_audit(
    'rider.location_exception_reviewed',
    'rider_location_exception_request',
    v_request.id::text,
    jsonb_build_object(
      'decision',p_decision,
      'order_id',v_request.order_id,
      'action',v_request.action,
      'rider_user_id',v_request.rider_user_id
    )
  );

  return jsonb_build_object(
    'success',true,
    'decision',p_decision,
    'order_id',v_request.order_id,
    'action',v_request.action,
    'task_status_restored',v_request.task_status_before_review
  );
end;
$function$;
