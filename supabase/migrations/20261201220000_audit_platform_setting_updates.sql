-- Platform setting changes are validated and recorded in the administrator audit trail.
create or replace function public.rabta_admin_update_setting(p_key text,p_value jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_minutes numeric;
  v_text text;
  v_old_value jsonb;
begin
  if auth.uid() is null or not public.rabta_admin_has_permission('settings.manage') then
    raise exception 'You are not authorized to change platform settings.';
  end if;

  if p_key in ('pickup_handling_minutes','customer_handover_minutes') then
    if p_value is null or jsonb_typeof(p_value)<>'number' then
      raise exception 'Setting must be a number.';
    end if;
    v_minutes := (p_value #>> '{}')::numeric;
    if v_minutes<0 or v_minutes>60 then
      raise exception 'Setting must be between 0 and 60 minutes.';
    end if;
  elsif p_key in ('support_whatsapp','support_email','support_message_en','support_message_ar','support_hours_en','support_hours_ar') then
    if p_value is null or jsonb_typeof(p_value)<>'string' then
      raise exception 'Support setting must be text.';
    end if;
    v_text := btrim(p_value #>> '{}');
    if length(v_text)>500 then
      raise exception 'Support setting is too long (maximum 500 characters).';
    end if;
    if p_key='support_whatsapp' and v_text<>'' and v_text !~ '^[0-9]{7,15}$' then
      raise exception 'Enter WhatsApp as 7 to 15 digits with country code, without + or spaces.';
    end if;
    if p_key='support_email' and v_text<>'' and v_text !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}$' then
      raise exception 'Enter a valid support email address.';
    end if;
  else
    raise exception 'Invalid platform setting.';
  end if;

  select setting_value into v_old_value
  from public.platform_settings
  where setting_key=p_key
  for update;
  if not found then raise exception 'Platform setting not found.'; end if;

  update public.platform_settings
  set setting_value=p_value,updated_at=now(),updated_by=auth.uid()
  where setting_key=p_key;

  insert into public.admin_audit_log(actor_id,action,target_type,target_id,details)
  values(
    auth.uid(),
    'platform_setting.updated',
    'platform_setting',
    p_key,
    jsonb_build_object('before',v_old_value,'after',p_value)
  );
end;
$$;

revoke all on function public.rabta_admin_update_setting(text,jsonb) from public, anon;
grant execute on function public.rabta_admin_update_setting(text,jsonb) to authenticated, service_role;
