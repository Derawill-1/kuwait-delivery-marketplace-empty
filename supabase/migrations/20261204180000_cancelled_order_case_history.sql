-- RABTA Admin: read-only history of a cancelled order's case (status changes, notes, replacement) from the audit log.
-- Impact: one new SECURITY DEFINER read function. No table or data changes. Rollback: drop function.
create or replace function public.rabta_admin_cancelled_order_history(p_order_id uuid)
returns table(created_at timestamptz, actor_name text, action text, details jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (public.rabta_admin_has_permission('orders.view') or public.rabta_admin_has_permission('disputes.view')) then
    raise exception 'Not authorized to view cancelled order history';
  end if;
  return query
    select l.created_at, s.full_name, l.action, l.details
      from public.admin_audit_log l
      left join public.admin_staff s on s.user_id = l.actor_id
     where l.target_id = p_order_id::text
       and (l.action like 'cancelled_order.%' or l.action like 'vendor_order.cancelled%')
     order by l.created_at desc limit 100;
end $$;
revoke all on function public.rabta_admin_cancelled_order_history(uuid) from public, anon;
grant execute on function public.rabta_admin_cancelled_order_history(uuid) to authenticated;
