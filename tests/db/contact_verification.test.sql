-- Contact verification gating, notifications and permissions. One transaction ending in an exception: nothing is kept.
do $$
declare
  adm uuid := gen_random_uuid(); care uuid := gen_random_uuid(); v1 uuid := gen_random_uuid(); r1 uuid := gen_random_uuid();
  out text := ''; fails text := ''; ok boolean; n int; s text;
begin
  insert into auth.users(id,email,aud,role) values (adm,'a@x.test','authenticated','authenticated'),(care,'c@x.test','authenticated','authenticated'),(v1,'v@x.test','authenticated','authenticated'),(r1,'r@x.test','authenticated','authenticated');
  insert into admin_staff(user_id,role_key,full_name) values (adm,'owner','Test Owner'),(care,'customer_care','Test Care');
  insert into vendor_profiles(user_id,vendor_number,business_name,location_address,location_lat,location_lng) values (v1,'C1','Contact One','addr',29.37,47.97);
  insert into rider_profiles(user_id) values (r1);
  perform set_config('app.rider_verification_submission','on',true);
  update rider_profiles set verification_status = 'submitted' where user_id = r1;
  perform set_config('app.rider_verification_submission','off',true);

  perform set_config('request.jwt.claim.sub', adm::text, true);
  -- C1 verify refused until both checks are recorded
  ok := false; begin perform rabta_admin_update_vendor_contact_check(v1, true, false, 'verified', null); exception when others then ok := true; end;
  ok := ok and (select contact_verification_status from vendor_profiles where user_id = v1) <> 'verified';
  out := out || 'C1_one_check_cannot_verify:' || ok || ';'; if not ok then fails := fails || 'C1 '; end if;
  -- C2 request update needs a reason
  ok := false; begin perform rabta_admin_update_vendor_contact_check(v1, false, false, 'update_requested', '  '); exception when others then ok := true; end;
  out := out || 'C2_reason_required:' || ok || ';'; if not ok then fails := fails || 'C2 '; end if;
  -- C3 request update resets checks, keeps account status, notifies the vendor
  perform rabta_admin_update_vendor_contact_check(v1, true, true, 'pending', 'called');
  s := (select account_status from vendor_profiles where user_id = v1);
  perform rabta_admin_update_vendor_contact_check(v1, true, true, 'update_requested', 'Mobile number does not answer');
  ok := (select not whatsapp_contact_checked and not local_call_checked from vendor_profiles where user_id = v1)
        and (select account_status from vendor_profiles where user_id = v1) = s
        and exists (select 1 from notifications where user_id = v1 and kind = 'contact_update_requested' and body like 'Mobile number%');
  out := out || 'C3_update_notifies_resets:' || ok || ';'; if not ok then fails := fails || 'C3 '; end if;
  -- C4 verify with both checks works, is audited, and notifies
  perform rabta_admin_update_vendor_contact_check(v1, true, true, 'verified', 'both ok');
  ok := (select contact_verification_status from vendor_profiles where user_id = v1) = 'verified'
        and exists (select 1 from notifications where user_id = v1 and kind = 'contact_verified')
        and (select count(*) from rabta_admin_contact_check_history(v1)) >= 3;
  out := out || 'C4_verify_audited:' || ok || ';'; if not ok then fails := fails || 'C4 '; end if;
  -- C5 rider approval needs both checks; approval/resubmission notify the rider
  ok := false; begin perform rabta_admin_review_rider_verification(r1, 'approved', null); exception when others then ok := true; end;
  perform rabta_admin_update_rider_contact_check(r1, true, true, 'ok');
  perform rabta_admin_review_rider_verification(r1, 'request_resubmission', 'Civil ID back image is blurry');
  ok := ok and exists (select 1 from notifications where user_id = r1 and kind = 'rider_resubmission_requested' and body like 'Civil ID back%')
        and (select not whatsapp_contact_checked from rider_profiles where user_id = r1);
  out := out || 'C5_rider_flow:' || ok || ';'; if not ok then fails := fails || 'C5 '; end if;
  -- C6 staff without the permission cannot change verification
  perform set_config('request.jwt.claim.sub', care::text, true);
  ok := false; begin perform rabta_admin_update_vendor_contact_check(v1, true, true, 'verified', null); exception when others then ok := true; end;
  out := out || 'C6_unauthorised_blocked:' || ok || ';'; if not ok then fails := fails || 'C6 '; end if;
  raise exception 'RESULT % :: %', case when fails = '' then 'ALL PASS' else 'FAILED[' || fails || ']' end, out;
end $$;
