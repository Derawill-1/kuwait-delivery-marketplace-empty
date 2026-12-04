-- Customer Care adjudicates vendor-stage Rider disputes before a stop is skipped.
-- False-claim suspensions are enforced by a database trigger, not client UI.

alter table public.rider_profiles
  add column if not exists suspended_until timestamptz;

create table if not exists public.rider_vendor_dispute_requests (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.rider_tasks(id) on delete restrict,
  order_id uuid not null references public.delivery_orders(id) on delete restrict,
  rider_user_id uuid not null references auth.users(id) on delete restrict,
  vendor_user_id uuid not null references auth.users(id) on delete restrict,
  support_case_id uuid not null unique references public.admin_support_cases(id) on delete restrict,
  reason text not null check (reason in (
    'Customer already picked up order',
    'Item unavailable',
    'Vendor does not want to prepare order'
  )),
  task_status_before_review text not null,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','rejected_false_claim')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);

create unique index if not exists rider_vendor_dispute_one_pending_per_order
  on public.rider_vendor_dispute_requests(order_id) where status='pending';

alter table public.rider_vendor_dispute_requests enable row level security;
revoke all on public.rider_vendor_dispute_requests from public,anon,authenticated;

-- Only the GPS-verified Rider stop action can reach this function. Its direct
-- authenticated execute grant remains revoked by the existing location migration.
create or replace function public.rider_skip_stop(
  p_task_id uuid,
  p_order_id uuid,
  p_reason text
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_rider uuid:=auth.uid();
  v_task public.rider_tasks%rowtype;
  v_order public.delivery_orders%rowtype;
  v_case_id uuid;
  v_case_number text;
  v_request_id uuid;
begin
  if v_rider is null then raise exception 'Please sign in.'; end if;
  if trim(coalesce(p_reason,'')) not in (
    'Customer already picked up order',
    'Item unavailable',
    'Vendor does not want to prepare order'
  ) then
    raise exception 'Select one of the available vendor-stage dispute reasons.';
  end if;

  select * into v_task
  from public.rider_tasks
  where id=p_task_id and rider_user_id=v_rider
  for update;

  if not found or v_task.status<>'accepted' then
    raise exception 'Vendor disputes can only be raised before pickup.';
  end if;

  select o.* into v_order
  from public.delivery_orders o
  join public.rider_task_orders x on x.order_id=o.id
  where x.task_id=p_task_id and x.order_id=p_order_id
    and x.stop_status='pending' and o.rider_task_id=p_task_id
  for update of o;

  if not found then raise exception 'This package is not awaiting pickup on your task.'; end if;

  if exists (
    select 1 from public.rider_vendor_dispute_requests
    where order_id=p_order_id and status='pending'
  ) then
    raise exception 'A Customer Care decision is already pending for this order.';
  end if;

  insert into public.admin_support_cases(
    category,priority,status,subject,description,order_id,vendor_user_id,rider_user_id,created_by
  )
  values(
    'delivery','high','open','Rider vendor dispute requires Customer Care',
    jsonb_build_object(
      'task_id',p_task_id,'order_id',p_order_id,
      'rider_user_id',v_rider,'vendor_user_id',v_order.vendor_user_id,
      'reason',trim(p_reason),'stage','at_vendor_before_pickup',
      'decision_required','Contact the vendor and approve or reject the Rider report.'
    )::text,
    p_order_id,v_order.vendor_user_id,v_rider,v_rider
  )
  returning id,case_number into v_case_id,v_case_number;

  insert into public.rider_vendor_dispute_requests(
    task_id,order_id,rider_user_id,vendor_user_id,support_case_id,reason,task_status_before_review
  )
  values(p_task_id,p_order_id,v_rider,v_order.vendor_user_id,v_case_id,trim(p_reason),v_task.status)
  returning id into v_request_id;

  update public.rider_tasks
  set status='review_required',updated_at=now()
  where id=p_task_id;

  insert into public.rider_task_events(task_id,rider_user_id,event_type,event_note)
  values(
    p_task_id,v_rider,'vendor_dispute_requested',
    jsonb_build_object('request_id',v_request_id,'order_id',p_order_id,
      'reason',p_reason,'case_id',v_case_id,'case_number',v_case_number)::text
  );

  return jsonb_build_object(
    'success',true,'request_id',v_request_id,'case_id',v_case_id,
    'case_number',v_case_number,'task_paused',true,'requires_customer_care',true
  );
end;
$function$;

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

-- Enforce the explicit three-day false-claim penalty even if a client bypasses
-- the normal acceptance screen and calls another task-creation RPC.
create or replace function public.rabta_block_suspended_rider_task()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_suspended_until timestamptz;
begin
  select suspended_until into v_suspended_until
  from public.rider_profiles where user_id=new.rider_user_id;

  if v_suspended_until is not null and v_suspended_until>now() then
    raise exception 'This Rider account is suspended until %.',
      to_char(v_suspended_until at time zone 'Asia/Kuwait','YYYY-MM-DD HH24:MI');
  end if;
  return new;
end;
$function$;

drop trigger if exists rabta_block_suspended_rider_task on public.rider_tasks;
create trigger rabta_block_suspended_rider_task
before insert on public.rider_tasks
for each row execute function public.rabta_block_suspended_rider_task();

revoke all on function public.rabta_admin_review_vendor_dispute(uuid,text,text) from public,anon,authenticated;
grant execute on function public.rabta_admin_review_vendor_dispute(uuid,text,text) to authenticated;
