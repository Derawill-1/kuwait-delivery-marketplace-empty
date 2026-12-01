-- These administrator RPCs must not be executable by anonymous callers.
-- Their SECURITY DEFINER bodies still enforce the administrator permission check.
revoke all on function public.rabta_admin_list_rider_verification_queue() from public, anon;
revoke all on function public.rabta_admin_update_rider_contact_check(uuid,boolean,boolean,text) from public, anon;

grant execute on function public.rabta_admin_list_rider_verification_queue() to authenticated, service_role;
grant execute on function public.rabta_admin_update_rider_contact_check(uuid,boolean,boolean,text) to authenticated, service_role;
