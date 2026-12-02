alter table public.platform_settings drop constraint if exists rabta_setting_value_type_check;
alter table public.platform_settings add constraint rabta_setting_value_type_check check (
 jsonb_typeof(setting_value)='number'
 or
 (setting_key in ('support_whatsapp','support_email','support_message_en','support_message_ar','support_hours_en','support_hours_ar') and jsonb_typeof(setting_value)='string')
);
