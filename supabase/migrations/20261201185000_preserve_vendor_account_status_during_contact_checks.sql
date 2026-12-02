-- Contact verification is independent from vendor account activation.
-- Preserve pending/active/suspended account status while recording contact checks.
create or replace function public.rabta_admin_update_vendor_contact_check(
  p_user_id uuid,
  p_whatsapp_checked boolean,
  p_call_checked boolean,
  p_status text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_record jsonb;
  new_whatsapp boolean;
  new_call boolean;
  current_account_status text;
begin
  if auth.uid() is null
     or not public.rabta_admin_has_permission('vendors.manage') then
    raise exception 'Not authorized to update vendor contact checks';
  end if;

  if p_status not in ('pending','verified','unreachable','update_requested') then
    raise exception 'Invalid contact verification status';
  end if;

  if p_status = 'verified'
     and (not coalesce(p_whatsapp_checked,false)
       or not coalesce(p_call_checked,false)) then
    raise exception 'Both WhatsApp and local-call checks must pass before verification';
  end if;

  select
    jsonb_build_object(
      'status', contact_verification_status,
      'whatsapp_checked', whatsapp_contact_checked,
      'call_checked', local_call_checked,
      'note', contact_verification_note,
      'account_status', account_status
    ),
    account_status
  into old_record, current_account_status
  from public.vendor_profiles
  where user_id = p_user_id
  for update;

  if not found then
    raise exception 'Vendor profile not found';
  end if;

  new_whatsapp := case
    when p_status in ('update_requested','unreachable') then false
    else coalesce(p_whatsapp_checked,false)
  end;
  new_call := case
    when p_status in ('update_requested','unreachable') then false
    else coalesce(p_call_checked,false)
  end;

  -- Deliberately do not change account_status here. Account activation,
  -- suspension and reactivation use the separate owner/delegated approval flow.
  update public.vendor_profiles
  set
    whatsapp_contact_checked = new_whatsapp,
    local_call_checked = new_call,
    contact_verification_status = p_status,
    contact_verification_note = nullif(trim(coalesce(p_note,'')),''),
    contact_verified_by = auth.uid(),
    contact_verified_at = case when p_status = 'verified' then now() else null end,
    updated_at = now()
  where user_id = p_user_id;

  insert into public.admin_audit_log(actor_id,action,target_type,target_id,details)
  values(
    auth.uid(),
    'vendor_contact_verification_updated',
    'vendor',
    p_user_id::text,
    jsonb_build_object(
      'before', old_record,
      'after', jsonb_build_object(
        'status', p_status,
        'whatsapp_checked', new_whatsapp,
        'call_checked', new_call,
        'note', nullif(trim(coalesce(p_note,'')),''),
        'account_status', current_account_status
      )
    )
  );
end;
$$;

revoke all on function public.rabta_admin_update_vendor_contact_check(uuid,boolean,boolean,text,text) from public, anon;
grant execute on function public.rabta_admin_update_vendor_contact_check(uuid,boolean,boolean,text,text) to authenticated, service_role;
