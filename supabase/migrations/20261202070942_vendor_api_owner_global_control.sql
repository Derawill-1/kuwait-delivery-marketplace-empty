insert into public.platform_settings(setting_key,setting_value,description)
values('vendor_api_global_enabled','0'::jsonb,'Owner-controlled global switch for vendor e-commerce API credentials and access.')
on conflict(setting_key) do nothing;
create or replace function public.rabta_owner_set_vendor_api_global_enabled(p_enabled boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_actor uuid := auth.uid();
begin
 if v_actor is null then raise exception 'Authentication required'; end if;
 if not exists(select 1 from public.admin_staff s join public.admin_roles r on r.role_key=s.role_key where s.user_id=v_actor and s.is_active=true and (s.role_key='owner' or '*'=any(r.permissions))) then raise exception 'Only the Platform Owner can change the global Vendor API switch'; end if;
 insert into public.platform_settings(setting_key,setting_value,description,updated_by)
 values('vendor_api_global_enabled',to_jsonb(case when p_enabled then 1 else 0 end),'Owner-controlled global switch for vendor e-commerce API credentials and access.',v_actor)
 on conflict(setting_key) do update set setting_value=excluded.setting_value,updated_at=now(),updated_by=v_actor;
 insert into public.admin_audit_log(actor_id,action,target_type,target_id,details)
 values(v_actor,'vendor_api.global_switch_changed','platform_setting','vendor_api_global_enabled',jsonb_build_object('enabled',p_enabled));
 return jsonb_build_object('success',true,'enabled',p_enabled);
end; $$;
revoke all on function public.rabta_owner_set_vendor_api_global_enabled(boolean) from public,anon;
grant execute on function public.rabta_owner_set_vendor_api_global_enabled(boolean) to authenticated;
