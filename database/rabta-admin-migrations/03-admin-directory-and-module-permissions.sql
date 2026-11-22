begin;

-- Additive permission alignment for the RABTA administrator modules.
update public.admin_roles set permissions = array(
 select distinct p from unnest(permissions || case role_key
  when 'owner' then array['*']::text[]
  when 'operations_manager' then array['dashboard.view','orders.view','orders.manage','tasks.manage','issues.view','issues.manage']::text[]
  when 'customer_care' then array['dashboard.view','support.view','support.manage','disputes.view','disputes.manage','orders.view','vendors.view','riders.view']::text[]
  when 'finance_manager' then array['dashboard.view','finance.view','vendor_payments.view','vendor_payments.manage','wallets.view','payouts.view','payouts.manage','payment_accounts.view','reports.finance']::text[]
  when 'rider_vendor_manager' then array['dashboard.view','riders.view','riders.manage','riders.verify','vendors.view','vendors.manage']::text[]
  when 'compliance_officer' then array['dashboard.view','incidents.view','incidents.manage','disputes.view','accounts.restrict']::text[]
  when 'system_admin' then array['dashboard.view','settings.view']::text[]
  else array[]::text[] end) p order by p
) where role_key in ('owner','operations_manager','customer_care','finance_manager','rider_vendor_manager','compliance_officer','system_admin');

create or replace function public.rabta_admin_list_people(p_search text default null,p_kind text default null)
returns table(user_id uuid,person_type text,full_name text,mobile text,business_name text,vendor_number text,account_status text,verification_status text,vehicle_type text,created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
 if p_kind is null or p_kind='vendor' then
  if public.rabta_admin_has_permission('vendors.view') then
   return query select v.user_id,'vendor'::text,v.business_name,v.mobile_number,v.business_name,v.vendor_number,v.account_status,null::text,null::text,v.created_at
   from public.vendor_profiles v
   where p_search is null or concat_ws(' ',v.business_name,v.vendor_number,v.mobile_number) ilike '%'||p_search||'%'
   order by v.created_at desc limit 250;
  end if;
 end if;
 if p_kind is null or p_kind='rider' then
  if public.rabta_admin_has_permission('riders.view') then
   return query select r.user_id,'rider'::text,r.full_name,r.whatsapp_mobile,null::text,null::text,null::text,r.verification_status,r.vehicle_type,r.created_at
   from public.rider_profiles r
   where p_search is null or concat_ws(' ',r.full_name,r.whatsapp_mobile,r.verification_status) ilike '%'||p_search||'%'
   order by r.created_at desc limit 250;
  end if;
 end if;
end; $$;

revoke all on function public.rabta_admin_list_people(text,text) from public,anon;
grant execute on function public.rabta_admin_list_people(text,text) to authenticated;

commit;
