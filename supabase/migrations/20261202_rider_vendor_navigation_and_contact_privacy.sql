create or replace function public.rider_task_vendor(p_task_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r jsonb;
begin
  if auth.uid() is null then
    raise exception 'Please sign in.';
  end if;

  select jsonb_build_object(
    'vendor_name', v.business_name,
    'vendor_number', v.vendor_number,
    'vendor_phone', v.mobile_number,
    'vendor_whatsapp', v.mobile_number,
    'pickup_address', o.pickup_address,
    'pickup_lat', o.pickup_lat,
    'pickup_lng', o.pickup_lng,
    'pickup_instructions', o.pickup_instructions
  )
  into r
  from public.rider_tasks t
  join public.rider_task_orders rto on rto.task_id = t.id
  join public.delivery_orders o on o.id = rto.order_id
  join public.vendor_profiles v on v.user_id = o.vendor_user_id
  where t.id = p_task_id
    and t.rider_user_id = auth.uid()
    and t.status in ('accepted','picked_up','in_progress','review_required')
  order by rto.stop_sequence
  limit 1;

  if r is null then
    raise exception 'Active task not found or access denied.';
  end if;

  return r;
end;
$$;

revoke all on function public.rider_task_vendor(uuid) from public, anon;
grant execute on function public.rider_task_vendor(uuid) to authenticated;

create or replace function public.rider_order_contact(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_mobile text;
begin
  if auth.uid() is null then
    raise exception 'Please sign in.';
  end if;

  select o.customer_name, o.customer_mobile
    into v_name, v_mobile
  from public.delivery_orders o
  join public.rider_task_orders rto on rto.order_id = o.id
  join public.rider_tasks t on t.id = rto.task_id
  where o.id = p_order_id
    and t.rider_user_id = auth.uid()
    and t.status in ('picked_up','in_progress','review_required')
    and rto.stop_status in ('picked_up','delivered','failed','returned')
    and not exists (
      select 1
      from public.rider_task_orders pending
      where pending.task_id = t.id
        and pending.stop_status not in ('picked_up','delivered','failed','returned','skipped')
    )
  limit 1;

  if v_mobile is null then
    raise exception 'Customer contact is available after the pickup stage is resolved.';
  end if;

  return jsonb_build_object('name', v_name, 'mobile', v_mobile);
end;
$$;

revoke all on function public.rider_order_contact(uuid) from public, anon;
grant execute on function public.rider_order_contact(uuid) to authenticated;
