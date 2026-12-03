-- Lets permitted admin staff resolve order ids (support cases, incidents, charges, payments) to both references.
create or replace function public.rabta_admin_order_refs(p_order_ids uuid[])
returns table(order_id uuid, order_number text, vendor_order_number text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.rabta_admin_has_permission('orders.view') or public.rabta_admin_has_permission('support.view')
          or public.rabta_admin_has_permission('disputes.view') or public.rabta_admin_has_permission('incidents.view')
          or public.rabta_admin_has_permission('vendor_payments.view') or public.rabta_admin_has_permission('wallets.view')) then
    raise exception 'Permission denied';
  end if;
  return query
  select o.id, o.order_number, o.vendor_order_number
  from public.delivery_orders o
  where o.id = any(coalesce(p_order_ids, '{}'::uuid[]))
  limit 500;
end;
$$;
revoke all on function public.rabta_admin_order_refs(uuid[]) from public, anon;
grant execute on function public.rabta_admin_order_refs(uuid[]) to authenticated, service_role;
