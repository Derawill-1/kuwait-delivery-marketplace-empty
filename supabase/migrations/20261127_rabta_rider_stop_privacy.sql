create or replace function public.rider_task_details(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rider_id uuid := auth.uid();
  result jsonb;
begin
  if rider_id is null then
    raise exception 'Please sign in.';
  end if;

  if not exists (
    select 1
    from public.rider_tasks t
    where t.id = p_task_id
      and t.rider_user_id = rider_id
      and t.status in ('accepted','picked_up','in_progress','review_required')
  ) then
    raise exception 'Active task not found or access denied.';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', rto.id,
        'order_id', o.id,
        'stop_sequence', rto.stop_sequence,
        'stop_status', rto.stop_status,
        'order', jsonb_build_object(
          'order_number', o.order_number,
          'customer_name',
            case when rto.stop_status in ('picked_up','delivered','failed','returned')
              then o.customer_name else null end,
          'delivery_address',
            case when rto.stop_status in ('picked_up','delivered','failed','returned')
              then o.delivery_address else null end
        )
      )
      order by rto.stop_sequence
    ),
    '[]'::jsonb
  )
  into result
  from public.rider_task_orders rto
  join public.delivery_orders o
    on o.id = rto.order_id
   and o.rider_task_id = p_task_id
  where rto.task_id = p_task_id;

  return result;
end;
$$;

revoke all on function public.rider_task_details(uuid) from public, anon;
grant execute on function public.rider_task_details(uuid) to authenticated;
