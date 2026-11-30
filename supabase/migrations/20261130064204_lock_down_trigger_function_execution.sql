-- Lock down trigger-only SECURITY DEFINER functions and remove mutable search paths.
-- Trigger invocation does not require application roles to have direct EXECUTE privileges.
DO $$
DECLARE
  v_function regprocedure;
BEGIN
  FOR v_function IN
    SELECT DISTINCT p.oid::regprocedure
    FROM pg_trigger t
    JOIN pg_proc p ON p.oid = t.tgfoid
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND NOT t.tgisinternal
  LOOP
    EXECUTE format(
      'REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated',
      v_function
    );
  END LOOP;
END
$$;

-- These helpers are needed by authenticated admin RPCs but must not be public.
REVOKE EXECUTE ON FUNCTION public.rabta_admin_has_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rabta_admin_has_permission(text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.rabta_admin_is_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rabta_admin_is_active() TO authenticated;

-- Operations data is admin-only; keep authenticated access for the in-app admin portal.
REVOKE EXECUTE ON FUNCTION public.rabta_admin_list_operations(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rabta_admin_list_operations(text, integer) TO authenticated;

-- Pin search_path for functions flagged by the Supabase security advisor.
ALTER FUNCTION public.protect_vendor_order_serial() SET search_path = '';
ALTER FUNCTION public.rabta_haversine_km(double precision, double precision, double precision, double precision) SET search_path = '';
ALTER FUNCTION public.rabta_vendor_initials(text) SET search_path = '';
