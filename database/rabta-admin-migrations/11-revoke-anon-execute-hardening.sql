-- RABTA hardening found during STAGING verification (2026-12-06). NOT APPLIED to dev or production.
-- Finding: on a real Supabase project, functions created without an explicit REVOKE are executable by `anon`
-- (default privileges). Pack 09's staff functions and the live rider_accept_task were never revoked.
-- Impact today is LOW: each function checks auth.uid()/permissions internally and rejects anon. This removes the
-- exposed surface entirely (defence in depth, and keeps them out of the anon PostgREST schema).
-- Rollback: grant execute on the same functions to anon.
begin;
revoke all on function public.rabta_admin_assign_existing_staff(uuid,text,text,boolean) from public, anon;
revoke all on function public.rabta_admin_set_staff_active(uuid,boolean) from public, anon;
revoke all on function public.rider_accept_task(uuid,uuid[]) from public, anon;
grant execute on function public.rabta_admin_assign_existing_staff(uuid,text,text,boolean) to authenticated;
grant execute on function public.rabta_admin_set_staff_active(uuid,boolean) to authenticated;
grant execute on function public.rider_accept_task(uuid,uuid[]) to authenticated;
commit;
