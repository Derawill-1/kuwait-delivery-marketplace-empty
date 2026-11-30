begin;
alter table public.platform_settings drop constraint if exists rabta_setting_numeric_value;
alter table public.platform_settings add constraint rabta_setting_value_type_check check (
 (setting_key in ('pickup_handling_minutes','customer_handover_minutes') and jsonb_typeof(setting_value)='number')
 or
 (setting_key in ('support_whatsapp','support_email','support_message_en','support_message_ar','support_hours_en','support_hours_ar') and jsonb_typeof(setting_value)='string')
);
insert into public.platform_settings(setting_key,setting_value,description)
values
 ('support_whatsapp','""'::jsonb,'RABTA support WhatsApp number in international format, digits only'),
 ('support_email','""'::jsonb,'RABTA support email address'),
 ('support_message_en','""'::jsonb,'Default message shown to users before contacting support in English'),
 ('support_message_ar','""'::jsonb,'Default message shown to users before contacting support in Arabic'),
 ('support_hours_en','""'::jsonb,'RABTA support availability in English'),
 ('support_hours_ar','""'::jsonb,'RABTA support availability in Arabic')
on conflict(setting_key) do nothing;
create or replace function public.rabta_admin_update_setting(p_key text,p_value jsonb)
returns void language plpgsql security definer set search_path = '' as $function$
declare v_minutes numeric; v_text text;
begin
 if not public.rabta_admin_has_permission('settings.manage') then raise exception 'You are not authorized to change platform settings.'; end if;
 if p_key in ('pickup_handling_minutes','customer_handover_minutes') then
  if p_value is null or jsonb_typeof(p_value)<>'number' then raise exception 'Setting must be a number.'; end if;
  v_minutes := (p_value #>> '{}')::numeric;
  if v_minutes<0 or v_minutes>60 then raise exception 'Setting must be between 0 and 60 minutes.'; end if;
 elsif p_key in ('support_whatsapp','support_email','support_message_en','support_message_ar','support_hours_en','support_hours_ar') then
  if p_value is null or jsonb_typeof(p_value)<>'string' then raise exception 'Support setting must be text.'; end if;
  v_text := btrim(p_value #>> '{}');
  if length(v_text)>500 then raise exception 'Support setting is too long (maximum 500 characters).'; end if;
  if p_key='support_whatsapp' and v_text<>'' and v_text !~ '^[0-9]{7,15}$' then raise exception 'Enter WhatsApp as 7 to 15 digits with country code, without + or spaces.'; end if;
  if p_key='support_email' and v_text<>'' and v_text !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$' then raise exception 'Enter a valid support email address.'; end if;
 else raise exception 'Invalid platform setting.';
 end if;
 update public.platform_settings set setting_value=p_value,updated_at=now(),updated_by=auth.uid() where setting_key=p_key;
 if not found then raise exception 'Platform setting not found.'; end if;
end;
$function$;
revoke all on function public.rabta_admin_update_setting(text,jsonb) from public,anon;
grant execute on function public.rabta_admin_update_setting(text,jsonb) to authenticated;
commit;
