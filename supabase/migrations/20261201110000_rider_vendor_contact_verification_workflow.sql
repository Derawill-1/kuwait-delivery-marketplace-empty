-- Rider and vendor contact verification workflow
alter table public.rider_profiles
  add column if not exists whatsapp_contact_checked boolean not null default false,
  add column if not exists local_call_checked boolean not null default false,
  add column if not exists contact_check_note text;

drop function if exists public.rabta_admin_list_rider_verification_queue();
create function public.rabta_admin_list_rider_verification_queue()
returns table(user_id uuid,full_name text,whatsapp_mobile text,civil_id_number text,civil_id_front_path text,civil_id_back_path text,verification_status text,submitted_at timestamptz,review_action text,review_note text,reviewed_at timestamptz,whatsapp_contact_checked boolean,local_call_checked boolean,contact_check_note text)
language plpgsql security definer set search_path=''
as $$
begin
 if not public.rabta_admin_has_permission('riders.verify') then raise exception 'Not authorized to review rider documents'; end if;
 return query select r.user_id,r.full_name,r.whatsapp_mobile,r.civil_id_number,r.civil_id_front_path,r.civil_id_back_path,r.verification_status,r.civil_id_submitted_at,r.verification_review_action,r.verification_review_note,r.verification_reviewed_at,r.whatsapp_contact_checked,r.local_call_checked,r.contact_check_note
 from public.rider_profiles r where r.verification_status in ('submitted','rejected') order by r.civil_id_submitted_at desc nulls last limit 250;
end; $$;

create or replace function public.rabta_admin_update_rider_contact_check(p_user_id uuid,p_whatsapp_checked boolean,p_call_checked boolean,p_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare old_record jsonb;
begin
 if auth.uid() is null or not public.rabta_admin_has_permission('riders.verify') then raise exception 'Not authorized to update rider contact checks'; end if;
 select jsonb_build_object('whatsapp_checked',whatsapp_contact_checked,'call_checked',local_call_checked,'note',contact_check_note) into old_record from public.rider_profiles where user_id=p_user_id for update;
 if not found then raise exception 'Rider profile not found'; end if;
 update public.rider_profiles set whatsapp_contact_checked=coalesce(p_whatsapp_checked,false),local_call_checked=coalesce(p_call_checked,false),contact_check_note=nullif(trim(coalesce(p_note,'')),''),updated_at=now() where user_id=p_user_id;
 insert into public.admin_audit_log(actor_id,action,target_type,target_id,details) values(auth.uid(),'rider_contact_verification_updated','rider',p_user_id::text,jsonb_build_object('before',old_record,'after',jsonb_build_object('whatsapp_checked',coalesce(p_whatsapp_checked,false),'call_checked',coalesce(p_call_checked,false),'note',nullif(trim(coalesce(p_note,'')),''))));
end; $$;

create or replace function public.rabta_admin_review_rider_verification(p_user_id uuid,p_decision text,p_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare old_status text; new_status text; action_name text; wa_checked boolean; call_checked boolean;
begin
 if auth.uid() is null or not public.rabta_admin_has_permission('riders.verify') then raise exception 'Not authorized to review rider documents'; end if;
 if p_decision not in ('approved','rejected','request_resubmission') then raise exception 'Invalid review decision'; end if;
 if p_decision<>'approved' and nullif(trim(coalesce(p_note,'')),'') is null then raise exception 'A reason is required for rejection or resubmission'; end if;
 select verification_status,whatsapp_contact_checked,local_call_checked into old_status,wa_checked,call_checked from public.rider_profiles where user_id=p_user_id for update;
 if not found then raise exception 'Rider profile not found'; end if;
 if old_status not in ('submitted','rejected') then raise exception 'Only submitted or resubmitted rider documents can be reviewed'; end if;
 if p_decision='approved' and (not coalesce(wa_checked,false) or not coalesce(call_checked,false)) then raise exception 'WhatsApp and local-call checks must both pass before rider approval'; end if;
 new_status:=case when p_decision='approved' then 'approved' else 'rejected' end;
 action_name:=case when p_decision='request_resubmission' then 'resubmission_requested' else p_decision end;
 perform set_config('app.rider_verification_submission','on',true);
 update public.rider_profiles set verification_status=new_status,approved_at=case when p_decision='approved' then now() else null end,verification_review_action=action_name,verification_review_note=nullif(trim(coalesce(p_note,'')),''),verification_reviewed_by=auth.uid(),verification_reviewed_at=now() where user_id=p_user_id;
 perform set_config('app.rider_verification_submission','off',true);
 insert into public.admin_audit_log(actor_id,action,target_type,target_id,details) values(auth.uid(),'rider_civil_id_'||action_name,'rider',p_user_id::text,jsonb_build_object('before_status',old_status,'after_status',new_status,'decision',p_decision,'note',nullif(trim(coalesce(p_note,'')),'')));
end; $$;

create or replace function public.rabta_admin_update_vendor_contact_check(p_user_id uuid,p_whatsapp_checked boolean,p_call_checked boolean,p_status text,p_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare old_record jsonb;
begin
 if auth.uid() is null or not public.rabta_admin_has_permission('vendors.manage') then raise exception 'Not authorized to update vendor contact checks'; end if;
 if p_status not in ('pending','verified','unreachable','update_requested') then raise exception 'Invalid contact verification status'; end if;
 if p_status='verified' and (not coalesce(p_whatsapp_checked,false) or not coalesce(p_call_checked,false)) then raise exception 'Both WhatsApp and local-call checks must pass before verification'; end if;
 select jsonb_build_object('status',contact_verification_status,'whatsapp_checked',whatsapp_contact_checked,'call_checked',local_call_checked,'note',contact_verification_note) into old_record from public.vendor_profiles where user_id=p_user_id for update;
 if not found then raise exception 'Vendor profile not found'; end if;
 update public.vendor_profiles set whatsapp_contact_checked=coalesce(p_whatsapp_checked,false),local_call_checked=coalesce(p_call_checked,false),contact_verification_status=p_status,account_status=case when p_status='verified' then 'verified' else 'pending' end,contact_verification_note=nullif(trim(coalesce(p_note,'')),''),contact_verified_by=auth.uid(),contact_verified_at=case when p_status='verified' then now() else null end,updated_at=now() where user_id=p_user_id;
 insert into public.admin_audit_log(actor_id,action,target_type,target_id,details) values(auth.uid(),'vendor_contact_verification_updated','vendor',p_user_id::text,jsonb_build_object('before',old_record,'after',jsonb_build_object('status',p_status,'whatsapp_checked',coalesce(p_whatsapp_checked,false),'call_checked',coalesce(p_call_checked,false),'note',nullif(trim(coalesce(p_note,'')),''))));
end; $$;

grant execute on function public.rabta_admin_update_rider_contact_check(uuid,boolean,boolean,text) to authenticated;
grant execute on function public.rabta_admin_list_rider_verification_queue() to authenticated;
grant execute on function public.rabta_admin_review_rider_verification(uuid,text,text) to authenticated;
grant execute on function public.rabta_admin_update_vendor_contact_check(uuid,boolean,boolean,text,text) to authenticated;
