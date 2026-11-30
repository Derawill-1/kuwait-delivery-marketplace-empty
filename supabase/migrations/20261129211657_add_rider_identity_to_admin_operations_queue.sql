-- Keep the Admin operations queue aligned with the deployed Rabta Dev function.
-- Adds assigned rider identity without exposing rider contact details.
begin;

drop function if exists public.rabta_admin_list_operations(text, integer);

create function public.rabta_admin_list_operations(
  p_status text default null,
  p_limit integer default 100
)
returns table(
  order_id uuid,
  order_number text,
  status text,
  created_at timestamptz,
  scheduled_date date,
  customer_name text,
  delivery_address text,
  vendor_name text,
  vendor_number text,
  route_distance_km numeric,
  estimated_duration_minutes integer,
  rider_name text,
  rider_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.rabta_admin_has_permission('orders.view') then
    raise exception 'Permission denied';
  end if;

  return query
  select
    o.id,
    o.order_number,
    o.status,
    o.created_at,
    o.scheduled_date,
    o.customer_name,
    o.delivery_address,
    v.business_name,
    v.vendor_number,
    o.route_distance_km,
    o.estimated_duration_minutes,
    coalesce(rp.full_name, 'Unassigned')::text,
    rt.status
  from public.delivery_orders o
  join public.vendor_profiles v on v.user_id = o.vendor_user_id
  left join public.rider_tasks rt on rt.id = o.rider_task_id
  left join public.rider_profiles rp on rp.user_id = rt.rider_user_id
  where p_status is null or o.status = p_status
  order by o.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 250));
end;
$$;

revoke all on function public.rabta_admin_list_operations(text, integer) from public, anon, authenticated;
grant execute on function public.rabta_admin_list_operations(text, integer) to authenticated;

commit;
