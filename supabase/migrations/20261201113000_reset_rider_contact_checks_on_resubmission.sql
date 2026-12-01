create or replace function public.rider_submit_verification()
returns void language plpgsql security definer set search_path=''
as $$
declare rider_id uuid := auth.uid();
begin
 if rider_id is null then raise exception 'Please sign in.'; end if;
 if not exists(select 1 from public.rider_profiles p where p.user_id=rider_id
   and nullif(trim(coalesce(p.civil_id_number,'')),'') is not null
   and nullif(trim(coalesce(p.civil_id_front_path,'')),'') is not null
   and nullif(trim(coalesce(p.civil_id_back_path,'')),'') is not null
   and p.verification_status<>'approved') then
   raise exception 'Enter your Civil ID number and upload both sides before submitting.';
 end if;
 perform set_config('app.rider_verification_submission','on',true);
 update public.rider_profiles set verification_status='submitted',civil_id_submitted_at=now(),
   verification_review_action=null,verification_review_note=null,verification_reviewed_by=null,
   verification_reviewed_at=null,whatsapp_contact_checked=false,local_call_checked=false,
   contact_check_note=null where user_id=rider_id;
 perform set_config('app.rider_verification_submission','off',true);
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
 update public.rider_profiles set verification_status=new_status,approved_at=case when p_decision='approved' then now() else null end,
   verification_review_action=action_name,verification_review_note=nullif(trim(coalesce(p_note,'')),''),
   verification_reviewed_by=auth.uid(),verification_reviewed_at=now(),
   whatsapp_contact_checked=case when p_decision='approved' then whatsapp_contact_checked else false end,
   local_call_checked=case when p_decision='approved' then local_call_checked else false end,
   contact_check_note=case when p_decision='approved' then contact_check_note else null end
 where user_id=p_user_id;
 perform set_config('app.rider_verification_submission','off',true);
 insert into public.admin_audit_log(actor_id,action,target_type,target_id,details)
 values(auth.uid(),'rider_civil_id_'||action_name,'rider',p_user_id::text,
 jsonb_build_object('before_status',old_status,'after_status',new_status,'decision',p_decision,'note',nullif(trim(coalesce(p_note,'')),'')));
end; $$;
