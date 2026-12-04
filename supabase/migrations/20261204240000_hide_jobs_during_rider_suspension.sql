-- Hide ordinary delivery opportunities while a false-claim suspension is active.
CREATE OR REPLACE FUNCTION public.rider_available_tasks()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Please sign in.';
  end if;

  if exists(select 1 from public.rider_profiles rp where rp.user_id=auth.uid() and rp.suspended_until>now()) then
    return '[]'::jsonb;
  end if;

  if not exists (select 1 from public.rider_profiles rp where rp.user_id = auth.uid()) then
    raise exception 'A rider profile is required.';
  end if;

  with singles as (
    select
      o.created_at as sort_date,
      jsonb_build_object(
        'task_type','single',
        'task_key',o.id,
        'order_id',o.id,
        'order_number',o.order_number,'vendor_serial',o.vendor_serial,'vendor_order_number',o.vendor_order_number,
        'vendor_number',(select v.vendor_number from public.vendor_profiles v where v.user_id = o.vendor_user_id),
        'vendor_name',(select v.business_name from public.vendor_profiles v where v.user_id = o.vendor_user_id),
        'pickup_address',o.pickup_address,
        'pickup_lat',o.pickup_lat,
        'pickup_lng',o.pickup_lng,
        'delivery_area',o.delivery_area,
        'delivery_block',o.delivery_block,
        'delivery_lat',o.delivery_lat,
        'delivery_lng',o.delivery_lng,
        'distance_km',o.route_distance_km,
        'eta_minutes',o.estimated_duration_minutes,
        'vendor_service_fee',o.rabta_service_fee,'rider_pay',o.rider_pay,
        'schedule_type',o.schedule_type,
        'scheduled_date',o.scheduled_date,
        'window_start',o.delivery_window_start,
        'window_end',o.delivery_window_end,
        'created_at',o.created_at
      ) as task_data
    from public.delivery_orders o
    where o.batch_id is null
      and o.status in ('pending','confirmed') and public.rabta_dispatch_allowed(o.payment_status)
  ),
  batches as (
    select
      min(o.created_at) as sort_date,
      jsonb_build_object(
        'task_type','batch',
        'task_key',o.batch_id,
        'batch_id',o.batch_id,
        'batch_number',b.batch_number,
        'vendor_number',(select v.vendor_number from public.vendor_profiles v where v.user_id = (array_agg(o.vendor_user_id))[1]),
        'vendor_name',(select v.business_name from public.vendor_profiles v where v.user_id = (array_agg(o.vendor_user_id))[1]),
        'pickup_address',min(o.pickup_address),
        'pickup_lat',min(o.pickup_lat),
        'pickup_lng',min(o.pickup_lng),
        'schedule_type',min(o.schedule_type),
        'scheduled_date',min(o.scheduled_date),
        'window_start',min(o.delivery_window_start),
        'window_end',min(o.delivery_window_end),
        'created_at',min(o.created_at),
        'orders',(
          select jsonb_agg(
            jsonb_build_object(
              'order_id',bo.id,
              'order_number',bo.order_number,'vendor_serial',bo.vendor_serial,'vendor_order_number',bo.vendor_order_number,
              'delivery_area',bo.delivery_area,
              'delivery_block',bo.delivery_block,
              'delivery_lat',bo.delivery_lat,
              'delivery_lng',bo.delivery_lng,
              'distance_km',bo.route_distance_km,
              'eta_minutes',bo.estimated_duration_minutes,
              'vendor_service_fee',bo.rabta_service_fee,'rider_pay',bo.rider_pay
            ) order by bo.created_at,bo.id
          )
          from public.delivery_orders bo
          where bo.batch_id = o.batch_id
        )
      ) as task_data
    from public.delivery_orders o
    join public.delivery_batches b on b.id = o.batch_id
    where o.status in ('pending','confirmed') and public.rabta_dispatch_allowed(o.payment_status)
    group by o.batch_id,b.batch_number
    having count(*) = (
      select count(*)
      from public.delivery_orders all_batch
      where all_batch.batch_id = o.batch_id
    )
  )
  select coalesce(jsonb_agg(feed.task_data order by feed.sort_date desc), '[]'::jsonb)
  into result
  from (
    select * from singles
    union all
    select * from batches
  ) feed;

  return result;
end;
$function$

revoke all on function public.rider_available_tasks() from public,anon;
grant execute on function public.rider_available_tasks() to authenticated;
