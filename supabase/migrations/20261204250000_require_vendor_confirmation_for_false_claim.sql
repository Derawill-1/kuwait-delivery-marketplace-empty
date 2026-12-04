-- A three-day false-claim suspension requires an actual vendor contact attempt,
-- explicit vendor confirmation recorded by the Admin, and a written review note.
alter table public.rider_vendor_dispute_requests
  add column if not exists vendor_confirmed_false_claim boolean not null default false;

drop function if exists public.rabta_admin_review_vendor_dispute(uuid,text,text);

create or replace function public.rabta_admin_review_vendor_dispute(
  p_case_id uuid,
  p_decision text,
  p_note text default null,
  p_vendor_confirmed_false_claim boolean default false
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_request public.rider_vendor_dispute_requests%rowtype;
  v_note text;
  v_remaining integer:=0;
  v_suspended_until timestamptz;
begin
  if not public.rabta_admin_has_permission('support.manage') then
    raise exception 'Permission denied';
  end if;
  if trim(coalesce(p_decision,'')) not in ('approve','reject','reject_false_claim') then
    raise exception 'Select a valid vendor dispute decision.';
  end if;

  select * into v_request
  from public.rider_vendor_dispute_requests
  where support_case_id=p_case_id
  for update;

  if not found or v_request.status<>'pending' then
    raise exception 'This vendor dispute is no longer pending.';
  end if;

  if p_decision='reject_false_claim' then
    if p_vendor_confirmed_false_claim is not true then
      raise exception 'Record explicit confirmation that the vendor verified the Rider claim was false.';
    end if;
    if nullif(trim(coalesce(p_note,'')),'') is null then
      raise exception 'Record the vendor confirmation and reason before applying a three-day suspension.';
    end if;
    if coalesce(v_request.vendor_contact_attempt_count,0)<1 then
      raise exception 'Call the vendor and record the contact attempt before applying a false-claim suspension.';
    end if;
  elsif p_vendor_confirmed_false_claim is true then
    raise exception 'Vendor false-claim confirmation is only valid for the false-claim decision.';
  end if;

  v_note:=coalesce(nullif(trim(p_note),''),case p_decision
    when 'approve' then 'Customer Care approved the Rider vendor dispute.'
    when 'reject_false_claim' then 'Vendor confirmed the Rider report was false; Rider suspended for three days.'
    else 'Customer Care rejected the Rider vendor dispute.'
  end);

  if p_decision='approve' then
    update public.rider_task_orders
    set stop_status='skipped',completed_at=now()
    where task_id=v_request.task_id and order_id=v_request.order_id and stop_status='pending';
    if not found then raise exception 'The disputed package is no longer awaiting pickup.'; end if;

    -- Release the disputed package as a single dispatch item. Keep the original
    -- task-stop row and event trail for Rider and Admin history.
    update public.delivery_orders
    set status='confirmed',rider_task_id=null,accepted_at=null,history_date=null,
        batch_id=null,updated_at=now()
    where id=v_request.order_id and rider_task_id=v_request.task_id;
    if not found then raise exception 'The disputed order could not be released for reassignment.'; end if;

    select count(*) into v_remaining
    from public.rider_task_orders
    where task_id=v_request.task_id and order_id<>v_request.order_id
      and stop_status in ('pending','picked_up');

    if v_remaining>0 then
      update public.rider_tasks
      set status=v_request.task_status_before_review,updated_at=now()
      where id=v_request.task_id and status='review_required';
    else
      update public.rider_tasks
      set status='cancelled',cancelled_at=now(),
          cancellation_reason='Customer Care approved a vendor-stage dispute.',
          updated_at=now()
      where id=v_request.task_id and status='review_required';
    end if;

    update public.rider_vendor_dispute_requests
    set status='approved',reviewed_by=auth.uid(),reviewed_at=now(),review_note=v_note
    where id=v_request.id;
  else
    update public.rider_vendor_dispute_requests
    set status=case when p_decision='reject_false_claim' then 'rejected_false_claim' else 'rejected' end,
        vendor_confirmed_false_claim=(p_decision='reject_false_claim'),
        reviewed_by=auth.uid(),reviewed_at=now(),review_note=v_note
    where id=v_request.id;

    update public.rider_tasks
    set status=v_request.task_status_before_review,updated_at=now()
    where id=v_request.task_id and status='review_required';

    if p_decision='reject_false_claim' then
      update public.rider_profiles
      set suspended_until=greatest(coalesce(suspended_until,now()),now())+interval '3 days',
          updated_at=now()
      where user_id=v_request.rider_user_id
      returning suspended_until into v_suspended_until;
      if not found then raise exception 'Rider profile not found; suspension could not be applied.'; end if;
    end if;
  end if;

  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(
    v_request.task_id,v_request.rider_user_id,
    case p_decision
      when 'approve' then 'vendor_dispute_approved'
      when 'reject_false_claim' then 'vendor_dispute_rejected_false_claim'
      else 'vendor_dispute_rejected'
    end,
    jsonb_build_object('request_id',v_request.id,'order_id',v_request.order_id,
      'decision',p_decision,'review_note',v_note,'reviewed_by',auth.uid(),
      'suspended_until',v_suspended_until)::text
  );

  update public.admin_support_cases
  set status='resolved',resolution_note=v_note,updated_at=now(),resolved_at=now()
  where id=p_case_id;

  perform public.rabta_admin_write_audit(
    'rider.vendor_dispute_reviewed','rider_vendor_dispute_request',v_request.id::text,
    jsonb_build_object('decision',p_decision,'order_id',v_request.order_id,
      'rider_user_id',v_request.rider_user_id,'vendor_user_id',v_request.vendor_user_id,
      'suspended_until',v_suspended_until,
      'vendor_confirmed_false_claim',p_vendor_confirmed_false_claim)
  );

  return jsonb_build_object(
    'success',true,'decision',p_decision,'order_id',v_request.order_id,
    'task_status_restored',case when p_decision='approve' and v_remaining=0
      then 'cancelled' else v_request.task_status_before_review end,
    'suspended_until',v_suspended_until,
    'vendor_confirmed_false_claim',p_vendor_confirmed_false_claim
  );
end;
$function$;

revoke all on function public.rabta_admin_review_vendor_dispute(uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.rabta_admin_review_vendor_dispute(uuid,text,text,boolean) to authenticated;
