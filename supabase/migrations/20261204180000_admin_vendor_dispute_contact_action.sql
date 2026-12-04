-- Expose a vendor phone number only to Customer Care staff reviewing a
-- pending vendor dispute, and record every contact attempt in the task timeline.

alter table public.rider_vendor_dispute_requests
  add column if not exists vendor_contact_attempted_at timestamptz,
  add column if not exists vendor_contact_attempt_count integer not null default 0;

create or replace function public.rabta_admin_vendor_dispute_contact(
  p_case_id uuid
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_request public.rider_vendor_dispute_requests%rowtype;
  v_vendor_name text;
  v_vendor_phone text;
begin
  if not public.rabta_admin_has_permission('support.manage') then
    raise exception 'Permission denied';
  end if;

  select * into v_request
  from public.rider_vendor_dispute_requests
  where support_case_id=p_case_id
  for update;

  if not found or v_request.status<>'pending' then
    raise exception 'This vendor dispute is no longer pending.';
  end if;

  select business_name,mobile_number
  into v_vendor_name,v_vendor_phone
  from public.vendor_profiles
  where user_id=v_request.vendor_user_id;

  if not found or nullif(trim(coalesce(v_vendor_phone,'')),'') is null then
    raise exception 'The vendor contact number is not available.';
  end if;

  update public.rider_vendor_dispute_requests
  set vendor_contact_attempted_at=now(),
      vendor_contact_attempt_count=vendor_contact_attempt_count+1
  where id=v_request.id;

  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(
    v_request.task_id,v_request.rider_user_id,'vendor_dispute_vendor_contact_attempted',
    jsonb_build_object(
      'request_id',v_request.id,'order_id',v_request.order_id,
      'case_id',p_case_id,'admin_user_id',auth.uid(),
      'attempt_number',v_request.vendor_contact_attempt_count+1
    )::text
  );

  perform public.rabta_admin_write_audit(
    'rider.vendor_dispute_vendor_contact_attempted',
    'rider_vendor_dispute_request',
    v_request.id::text,
    jsonb_build_object('order_id',v_request.order_id,'vendor_user_id',v_request.vendor_user_id)
  );

  return jsonb_build_object(
    'success',true,'vendor_name',v_vendor_name,'vendor_phone',v_vendor_phone,
    'attempt_number',v_request.vendor_contact_attempt_count+1
  );
end;
$function$;

revoke all on function public.rabta_admin_vendor_dispute_contact(uuid) from public,anon,authenticated;
grant execute on function public.rabta_admin_vendor_dispute_contact(uuid) to authenticated;

-- A false-claim suspension requires an auditable vendor-contact attempt first.
create or replace function public.rabta_admin_review_vendor_dispute(
  p_case_id uuid,
  p_decision text,
  p_note text default null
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
  if p_decision not in ('approve','reject','reject_false_claim') then
    raise exception 'Select a valid vendor dispute decision.';
  end if;

  select * into v_request
  from public.rider_vendor_dispute_requests
  where support_case_id=p_case_id
  for update;

  if not found or v_request.status<>'pending' then
    raise exception 'This vendor dispute is no longer pending.';
  end if;
  if p_decision='reject_false_claim' and coalesce(v_request.vendor_contact_attempt_count,0)=0 then
    raise exception 'Contact the vendor before recording a false-claim suspension.';
  end if;

  v_note:=coalesce(nullif(trim(p_note),''),case p_decision
    when 'approve' then 'Customer Care approved the Rider vendor dispute.'
    when 'reject_false_claim' then 'Vendor contact completed; Rider report determined false and Rider suspended for three days.'
    else 'Customer Care rejected the Rider vendor dispute.'
  end);

  if p_decision='approve' then
    update public.rider_task_orders
    set stop_status='skipped',completed_at=now()
    where task_id=v_request.task_id and order_id=v_request.order_id and stop_status='pending';
    if not found then raise exception 'The disputed package is no longer awaiting pickup.'; end if;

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
      'vendor_contact_attempted_at',v_request.vendor_contact_attempted_at,
      'vendor_contact_attempt_count',v_request.vendor_contact_attempt_count,
      'suspended_until',v_suspended_until)::text
  );

  update public.admin_support_cases
  set status='resolved',resolution_note=v_note,updated_at=now(),resolved_at=now()
  where id=p_case_id;

  perform public.rabta_admin_write_audit(
    'rider.vendor_dispute_reviewed','rider_vendor_dispute_request',v_request.id::text,
    jsonb_build_object('decision',p_decision,'order_id',v_request.order_id,
      'rider_user_id',v_request.rider_user_id,'vendor_user_id',v_request.vendor_user_id,
      'suspended_until',v_suspended_until)
  );

  return jsonb_build_object(
    'success',true,'decision',p_decision,'order_id',v_request.order_id,
    'task_status_restored',case when p_decision='approve' and v_remaining=0
      then 'cancelled' else v_request.task_status_before_review end,
    'suspended_until',v_suspended_until
  );
end;
$function$;

revoke all on function public.rabta_admin_review_vendor_dispute(uuid,text,text) from public,anon,authenticated;
grant execute on function public.rabta_admin_review_vendor_dispute(uuid,text,text) to authenticated;
