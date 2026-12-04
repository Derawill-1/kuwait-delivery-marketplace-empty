-- RABTA: contact verification decisions now (1) require a reason when asking for an update / marking unreachable,
-- (2) notify the vendor or rider through the shared `notifications` table, and (3) expose a per-user history.
-- Impact: replaces three existing SECURITY DEFINER functions with the same signatures and permissions; adds one read RPC.
-- Verification rules are unchanged: approval/verification needs BOTH WhatsApp and local-call checks recorded, and a
-- request-update / rejection resets both flags. Verification stays separate from account activation (account_status
-- is never touched here). Data safety: no rows are rewritten. Rollback: restore the previous function bodies.

create or replace function public.rabta_admin_update_vendor_contact_check(
  p_user_id uuid, p_whatsapp_checked boolean, p_call_checked boolean, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare old_record jsonb; new_whatsapp boolean; new_call boolean; current_account_status text; v_note text;
begin
  if auth.uid() is null or not public.rabta_admin_has_permission('vendors.manage') then
    raise exception 'Not authorized to update vendor contact checks';
  end if;
  if p_status not in ('pending','verified','unreachable','update_requested') then
    raise exception 'Invalid contact verification status';
  end if;
  v_note := nullif(trim(coalesce(p_note,'')),'');
  if p_status in ('update_requested','unreachable') and v_note is null then
    raise exception 'A reason is required when requesting an update or marking the contact unreachable';
  end if;
  if p_status = 'verified' and (not coalesce(p_whatsapp_checked,false) or not coalesce(p_call_checked,false)) then
    raise exception 'Both WhatsApp and local-call checks must pass before verification';
  end if;
  select jsonb_build_object('status', contact_verification_status,'whatsapp_checked', whatsapp_contact_checked,
           'call_checked', local_call_checked,'note', contact_verification_note,'account_status', account_status), account_status
    into old_record, current_account_status
    from public.vendor_profiles where user_id = p_user_id for update;
  if not found then raise exception 'Vendor profile not found'; end if;
  new_whatsapp := case when p_status in ('update_requested','unreachable') then false else coalesce(p_whatsapp_checked,false) end;
  new_call     := case when p_status in ('update_requested','unreachable') then false else coalesce(p_call_checked,false) end;
  update public.vendor_profiles set whatsapp_contact_checked = new_whatsapp, local_call_checked = new_call,
         contact_verification_status = p_status, contact_verification_note = v_note, contact_verified_by = auth.uid(),
         contact_verified_at = case when p_status = 'verified' then now() else null end, updated_at = now()
   where user_id = p_user_id;
  insert into public.admin_audit_log(actor_id,action,target_type,target_id,details) values(
    auth.uid(),'vendor_contact_verification_updated','vendor',p_user_id::text,
    jsonb_build_object('before', old_record,'after', jsonb_build_object('status', p_status,'whatsapp_checked', new_whatsapp,
      'call_checked', new_call,'note', v_note,'account_status', current_account_status)));
  if p_status in ('update_requested','unreachable','verified') then
    insert into public.notifications(user_id, kind, title, body, link_section, data) values (
      p_user_id,
      case p_status when 'verified' then 'contact_verified' else 'contact_update_requested' end,
      case p_status when 'verified' then 'Your business contact is verified' else 'RABTA needs an update from you' end,
      case p_status when 'verified' then 'RABTA has verified your WhatsApp and phone contact.' else coalesce(v_note,'Please update your contact details.') end,
      'profile', jsonb_build_object('status', p_status));
  end if;
end $$;

create or replace function public.rabta_admin_review_rider_verification(p_user_id uuid, p_decision text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare old_status text; new_status text; action_name text; wa_checked boolean; call_checked boolean; v_note text;
begin
  if auth.uid() is null or not public.rabta_admin_has_permission('riders.verify') then
    raise exception 'Not authorized to review rider documents';
  end if;
  if p_decision not in ('approved','rejected','request_resubmission') then raise exception 'Invalid review decision'; end if;
  v_note := nullif(trim(coalesce(p_note,'')),'');
  if p_decision <> 'approved' and v_note is null then raise exception 'A reason is required for rejection or resubmission'; end if;
  select verification_status, whatsapp_contact_checked, local_call_checked into old_status, wa_checked, call_checked
    from public.rider_profiles where user_id = p_user_id for update;
  if not found then raise exception 'Rider profile not found'; end if;
  if old_status not in ('submitted','rejected') then raise exception 'Only submitted or resubmitted rider documents can be reviewed'; end if;
  if p_decision = 'approved' and (not coalesce(wa_checked,false) or not coalesce(call_checked,false)) then
    raise exception 'WhatsApp and local-call checks must both pass before rider approval';
  end if;
  new_status := case when p_decision = 'approved' then 'approved' else 'rejected' end;
  action_name := case when p_decision = 'request_resubmission' then 'resubmission_requested' else p_decision end;
  perform set_config('app.rider_verification_submission','on',true);
  update public.rider_profiles set verification_status = new_status,
         approved_at = case when p_decision = 'approved' then now() else null end,
         verification_review_action = action_name, verification_review_note = v_note,
         verification_reviewed_by = auth.uid(), verification_reviewed_at = now(),
         whatsapp_contact_checked = case when p_decision = 'approved' then whatsapp_contact_checked else false end,
         local_call_checked = case when p_decision = 'approved' then local_call_checked else false end,
         contact_check_note = case when p_decision = 'approved' then contact_check_note else null end
   where user_id = p_user_id;
  perform set_config('app.rider_verification_submission','off',true);
  insert into public.admin_audit_log(actor_id,action,target_type,target_id,details) values(
    auth.uid(),'rider_civil_id_'||action_name,'rider',p_user_id::text,
    jsonb_build_object('before_status',old_status,'after_status',new_status,'decision',p_decision,'note',v_note));
  insert into public.notifications(user_id, kind, title, body, link_section, data) values (
    p_user_id,
    case p_decision when 'approved' then 'rider_approved' when 'rejected' then 'rider_rejected' else 'rider_resubmission_requested' end,
    case p_decision when 'approved' then 'You are approved to deliver' when 'rejected' then 'Your registration was not approved' else 'RABTA needs updated details' end,
    case p_decision when 'approved' then 'Your identity review is complete. You can now accept jobs.' else coalesce(v_note,'Please review your details.') end,
    'account', jsonb_build_object('decision', p_decision));
end $$;

-- Reads the audit trail for one vendor or rider contact verification (decisions, notes, who/when).
create or replace function public.rabta_admin_contact_check_history(p_user_id uuid)
returns table(created_at timestamptz, actor_id uuid, action text, details jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (public.rabta_admin_has_permission('vendors.view') or public.rabta_admin_has_permission('riders.verify')) then
    raise exception 'Not authorized to view verification history';
  end if;
  return query
    select l.created_at, l.actor_id, l.action, l.details
      from public.admin_audit_log l
     where l.target_id = p_user_id::text
       and (l.action in ('vendor_contact_verification_updated','rider_contact_verification_updated')
            or l.action like 'rider_civil_id_%')
     order by l.created_at desc limit 100;
end $$;
revoke all on function public.rabta_admin_contact_check_history(uuid) from public, anon;
grant execute on function public.rabta_admin_contact_check_history(uuid) to authenticated;
