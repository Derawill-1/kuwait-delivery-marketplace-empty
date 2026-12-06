#!/usr/bin/env bash
# Applies the staging base schema + admin packs 04..10 to a SCRATCH PostgreSQL (never a real project), then runs
# behavioural tests: emergency policy, rider_accept_task (pause/resume/concurrency), staff protection, incident lifecycle,
# fraud review, Owner BI. Each call is its own autocommit session, like a PostgREST request.
# Usage: PSQL="psql -h /path/sock -p 54329 -U postgres" bash tests/staging/run-local-pack-tests.sh
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"; ROOT="$DIR/../.."; PSQL="${PSQL:?set PSQL}"; DB=rabta_pack_test
TMPD="$(mktemp -d)"
$PSQL -d postgres -qc "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
q(){ $PSQL -d $DB -At -q -c "$1" 2>&1; }
cat > "$TMPD/shim.sql" <<'S'
do $$ begin
 if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; end $$;
create schema auth; create table auth.users(id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role;
S
$PSQL -d $DB -q -v ON_ERROR_STOP=1 -f "$TMPD/shim.sql" >/dev/null || { echo "SHIM FAILED"; exit 2; }
$PSQL -d $DB -q -v ON_ERROR_STOP=1 -f "$DIR/00-staging-base-schema.sql" >/dev/null || { echo "BASE FAILED"; exit 2; }
for p in 04 05 06 07 08 09 10; do
  f=$(ls "$ROOT"/database/rabta-admin-migrations/$p-*.sql); out=$($PSQL -d $DB -q -v ON_ERROR_STOP=1 -f "$f" 2>&1) || { echo "PACK $p FAILED: $out" | head -5; exit 2; }
done
# schema privileges the real project has by default for new objects
$PSQL -d $DB -qc "grant select on all tables in schema public to authenticated" >/dev/null
$PSQL -d $DB -qc "revoke all on public.admin_emergency_duty, public.rider_emergency_events, public.rider_emergency_recipients, public.rider_emergency_reports, public.admin_incident_events from authenticated" >/dev/null

pass=0; fail=0
ok(){ if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "PASS $1"; else fail=$((fail+1)); echo "FAIL $1: expected [$3] got [$2]"; fi; }
U(){ # run SQL as an authenticated user: U <uuid> <sql>
  $PSQL -d $DB -At -q -c "set role authenticated; select set_config('request.jwt.claim.sub','$1',false) is not null; $2" 2>&1 | grep -v '^t$'; }
A(){ $PSQL -d $DB -At -q -c "set role anon; $1" 2>&1; }
has_err(){ echo "$1" | grep -c '^ERROR:'; }
O=00000000-0000-0000-0000-00000000a001; C1=00000000-0000-0000-0000-00000000a002; C2=00000000-0000-0000-0000-00000000a003; K=00000000-0000-0000-0000-00000000a004
R1=00000000-0000-0000-0000-00000000b001; R2=00000000-0000-0000-0000-00000000b002; R3=00000000-0000-0000-0000-00000000b003; RN=00000000-0000-0000-0000-00000000b004; V=00000000-0000-0000-0000-00000000c001; X=00000000-0000-0000-0000-00000000d001
q "insert into auth.users(id,email) values ('$O','o@x'),('$C1','c1@x'),('$C2','c2@x'),('$K','k@x'),('$R1','r1@x'),('$R2','r2@x'),('$R3','r3@x'),('$RN','rn@x'),('$V','v@x'),('$X','x@x');
 insert into admin_roles(role_key,role_name,permissions) values ('owner','Owner','{*}'),('compliance','Compliance','{incidents.view,incidents.manage,dashboard.view}'),('care','Care','{dashboard.view,support.view}');
 insert into admin_staff(user_id,role_key,full_name) values ('$O','owner','Owner'),('$C1','compliance','Comp One'),('$C2','compliance','Comp Two'),('$K','care','Care');
 insert into rider_profiles(user_id,full_name,verification_status) values ('$R1','Rider1','approved'),('$R2','Rider2','approved'),('$R3','Rider3','approved'),('$RN','NewRider','submitted');
 insert into vendor_profiles(user_id,vendor_number,business_name,account_status) values ('$V','V1','Shop','active');" >/dev/null
echo "[setup] applied base + packs 04-10 OK"

# ---------- E: emergency policy ----------
ok "E1 owner sets C1 on duty (audited)" "$(U $O "select public.rabta_owner_set_emergency_duty('$C1',true,'Night shift')" >/dev/null; q "select count(*) from admin_audit_log where action='rider_emergency.duty_changed'")" "1"
ok "E1 non-owner cannot set duty" "$(has_err "$(U $C1 "select public.rabta_owner_set_emergency_duty('$C2',true,'x')")")" "1"
ok "E1 cannot put non-incident staff on duty" "$(has_err "$(U $O "select public.rabta_owner_set_emergency_duty('$K',true,'x')")")" "1"
ok "E1 anon cannot call duty/report functions" "$(has_err "$(A "select public.rabta_owner_set_emergency_duty('$C2',true,'x')")")/$(has_err "$(A "select public.rider_report_emergency(null,'other','x')")")" "1/1"
r=$(U $R1 "select public.rider_report_emergency(null,'medical','chest pain')")
ok "E2 first report created, not rate limited" "$(echo "$r" | grep -c '"rate_limited": false')" "1"
ok "E2 only the on-duty staff member notified (not C2, not care, not owner)" "$(q "select string_agg(distinct user_id::text,',') from notifications where kind='rider_emergency'")" "$C1"
ok "E2 recipient row + created/notified events" "$(q "select (select count(*) from rider_emergency_recipients where reason='on_duty')||'/'||(select string_agg(event_type,',' order by created_at,event_type) from rider_emergency_events)")" "1/created,notified"
ok "E2 report purge_after about 90 days" "$(q "select (purge_after between now()+interval '89 days' and now()+interval '91 days')::text from rider_emergency_reports")" "true"
U $R1 "select public.rider_report_emergency(null,'threat','second')" >/dev/null; U $R1 "select public.rider_report_emergency(null,'threat','third')" >/dev/null
ok "E4 three new reports exist" "$(q "select count(*) from rider_emergency_reports where rider_user_id='$R1'")" "3"
r4=$(U $R1 "select public.rider_report_emergency(null,'threat','fourth, still in danger', 29.37, 47.98)")
ok "E4 4th call succeeds as escalation, no new report" "$(echo "$r4" | grep -c '"escalated": true')/$(q "select count(*) from rider_emergency_reports where rider_user_id='$R1'")/$(q "select escalation_count from rider_emergency_reports where rider_user_id='$R1' order by created_at desc limit 1")" "1/3/1"
ok "E4 escalation re-notifies on-duty and stores the explicit location" "$(q "select (select count(*) from notifications where title='Rider emergency escalated' and user_id='$C1')||'/'||(select count(*) from rider_emergency_reports where latitude=29.37 and longitude=47.98)")" "1/1"
r5=$(U $R1 "select public.rider_report_emergency(null,'threat','fifth immediately')")
ok "E4 5th call within 2 minutes: success, suppressed counter only, no extra notification" "$(echo "$r5" | grep -c '"success": true')/$(q "select suppressed_count from rider_emergency_reports where rider_user_id='$R1' order by created_at desc limit 1")/$(q "select count(*) from notifications where title='Rider emergency escalated'")" "1/1/1"
rep=$(q "select id from rider_emergency_reports where rider_user_id='$R1' order by created_at desc limit 1")
ok "E8 compliance (incidents.manage) acknowledges: ack fields + recipient acknowledgement" "$(U $C1 "select public.rabta_admin_update_rider_emergency_report('$rep','acknowledged','On our way')" >/dev/null; q "select (acknowledged_by='$C1')::text||'/'||(select (acknowledged_at is not null)::text from rider_emergency_recipients where report_id='$rep' and recipient_user_id='$C1' order by notified_at limit 1) from rider_emergency_reports where id='$rep'")" "true/true"
ok "E8 resolve without note refused" "$(has_err "$(U $C1 "select public.rabta_admin_update_rider_emergency_report('$rep','resolved','')")")" "1"
ok "E8 care staff (no incidents perms) denied update, history" "$(has_err "$(U $K "select public.rabta_admin_update_rider_emergency_report('$rep','resolved','x')")")/$(has_err "$(U $K "select public.rabta_admin_emergency_report_history('$rep')")")" "1/1"
U $C1 "select public.rabta_admin_update_rider_emergency_report('$rep','resolved','Rider safe, police informed')" >/dev/null
ok "E8 resolved: resolved_by/at set, incident+case resolved, closed report cannot be updated again" "$(q "select (resolved_by='$C1')::text||'/'||(select status from admin_incidents where id=incident_id)||'/'||(select status from admin_support_cases where id=support_case_id) from rider_emergency_reports where id='$rep'")/$(has_err "$(U $C1 "select public.rabta_admin_update_rider_emergency_report('$rep','responding','x')")")" "true/resolved/resolved/1"
r6=$(U $R1 "select public.rider_report_emergency(null,'threat','they are back')")
ok "E5 after staff closed it, a new call REOPENS the report (never lost) and re-notifies" "$(q "select status from rider_emergency_reports where id='$rep'")/$(q "select status from admin_incidents where id=(select incident_id from rider_emergency_reports where id='$rep')")/$(q "select count(*) from rider_emergency_events where report_id='$rep' and event_type='reopened'")" "open/open/1"
ok "E8 history shows events and recipients with acknowledgement" "$(U $C1 "select (jsonb_array_length(h->'events')>=6)::text||'/'||(jsonb_array_length(h->'recipients')>=2)::text from (select public.rabta_admin_emergency_report_history('$rep') h) s")" "true/true"
ok "E7 another rider is unaffected by R1's limit" "$(U $R2 "select public.rider_report_emergency(null,'other','flat tyre')" | grep -c '"rate_limited": false')" "1"
q "update rider_emergency_reports set created_at=now()-interval '16 minutes' where rider_user_id='$R1'" >/dev/null
ok "E6 after the 15-minute window a genuinely new report is created again" "$(U $R1 "select public.rider_report_emergency(null,'accident','new accident')" | grep -c '"rate_limited": false')/$(q "select count(*) from rider_emergency_reports where rider_user_id='$R1'")" "1/4"
ok "E11 half-coordinates and invalid latitude refused; no-location report stores nulls" "$(has_err "$(U $R3 "select public.rider_report_emergency(null,'other','x',10.0,null)")")/$(has_err "$(U $R3 "select public.rider_report_emergency(null,'other','x',95.0,10.0)")")" "1/1"
U $R3 "select public.rider_report_emergency(null,'other','no location given')" >/dev/null
ok "E11 no location stored unless supplied" "$(q "select (latitude is null and longitude is null and location_captured_at is null)::text from rider_emergency_reports where rider_user_id='$R3'")" "true"
ok "E8 non-rider (vendor) and unauthenticated refused" "$(has_err "$(U $V "select public.rider_report_emergency(null,'other','x')")")/$(has_err "$($PSQL -d $DB -At -q -c "set role authenticated; select public.rider_report_emergency(null,'other','x')" 2>&1)")" "1/1"
ok "E10 authenticated users cannot read emergency tables directly" "$(has_err "$(U $R1 "select * from rider_emergency_reports")")/$(has_err "$(U $C1 "select * from rider_emergency_recipients")")/$(has_err "$(U $C1 "select * from admin_emergency_duty")")" "1/1/1"
# fallback to owner when nobody on duty
q "update admin_emergency_duty set on_duty=false" >/dev/null; q "delete from notifications" >/dev/null
U $RN "select public.rider_report_emergency(null,'other','unapproved rider emergency')" >/dev/null
ok "E3 nobody on duty -> Owner fallback only; unapproved riders can still report" "$(q "select string_agg(user_id::text,',') from notifications where kind='rider_emergency'")/$(q "select reason from rider_emergency_recipients order by notified_at desc limit 1")" "$O/owner_fallback"
# E13 flood: 8 parallel calls by one fresh rider
q "insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000b0ff','flood@x'); insert into rider_profiles(user_id,full_name,verification_status) values ('00000000-0000-0000-0000-00000000b0ff','Flooder','approved')" >/dev/null
for i in 1 2 3 4 5 6 7 8; do ( U 00000000-0000-0000-0000-00000000b0ff "select public.rider_report_emergency(null,'other','flood $i')" > "$TMPD/flood$i.out" ) & done; wait
ok "E13 8 simultaneous calls: exactly 3 reports, all 8 calls succeeded, none errored" "$(q "select count(*) from rider_emergency_reports where rider_user_id='00000000-0000-0000-0000-00000000b0ff'")/$(cat $TMPD/flood*.out | grep -c '"success": true')/$(cat $TMPD/flood*.out | grep -c ERROR)" "3/8/0"
ok "E13 notifications bounded (not one per call)" "$(q "select (count(*) <= 5)::text from notifications where kind='rider_emergency' and (data->>'report_number') in (select report_number from rider_emergency_reports where rider_user_id='00000000-0000-0000-0000-00000000b0ff')")" "true"
# E12 retention
fr=$(q "select id from rider_emergency_reports where rider_user_id='$R2' limit 1"); U $O "select public.rabta_admin_update_rider_emergency_report('$fr','false_alarm','tested')" >/dev/null
q "update rider_emergency_reports set purge_after=now()-interval '1 day' where id='$fr' or rider_user_id='$R3'" >/dev/null
ok "E12 non-owner cannot run redaction" "$(has_err "$(U $C1 "select public.rabta_admin_redact_expired_emergency_reports()")")" "1"
U $O "select public.rabta_owner_set_emergency_legal_hold('$fr',true,'police request')" >/dev/null
ok "E12 legal hold blocks redaction; open expired report is not redacted" "$(U $O "select public.rabta_admin_redact_expired_emergency_reports()")" "0"
U $O "select public.rabta_owner_set_emergency_legal_hold('$fr',false,'released')" >/dev/null
ok "E12 owner redaction: closed+expired redacted, open one untouched, history kept, audited" "$(U $O "select public.rabta_admin_redact_expired_emergency_reports()")/$(q "select (description like '[redacted%')::text||'/'||(latitude is null)::text||'/'||(redacted_at is not null)::text from rider_emergency_reports where id='$fr'")/$(q "select (redacted_at is null)::text from rider_emergency_reports where rider_user_id='$R3'")/$(q "select count(*) from rider_emergency_events where report_id='$fr'")/$(q "select count(*) from admin_audit_log where action='rider_emergency.retention_redaction'")" "1/true/true/true/true/6/1"

# ---------- A: rider_accept_task (pack 06) ----------
for i in 1 2 3; do q "insert into delivery_orders(id,order_number,vendor_user_id,customer_name,customer_mobile,pickup_address,delivery_address,status,payment_status) values ('00000000-0000-0000-0000-0000000e000$i','ORD$i','$V','c','1','p','d','pending','paid')" >/dev/null; done
q "insert into delivery_orders(id,order_number,vendor_user_id,customer_name,customer_mobile,pickup_address,delivery_address,status,payment_status) values ('00000000-0000-0000-0000-0000000e0009','ORD9','$V','c','1','p','d','pending','unpaid')" >/dev/null
E1=00000000-0000-0000-0000-0000000e0001; E2=00000000-0000-0000-0000-0000000e0002; E3=00000000-0000-0000-0000-0000000e0003; E9=00000000-0000-0000-0000-0000000e0009
ok "A4 unpaid order cannot be accepted" "$(U $R2 "select public.rider_accept_task('$E9')" | grep -c 'no longer available')" "1"
ok "A4 unapproved rider cannot accept" "$(U $RN "select public.rider_accept_task('$E1')" | grep -c 'must be approved')" "1"
ok "A5 non-owner cannot pause; anon cannot" "$(has_err "$(U $C1 "select public.rabta_owner_set_task_acceptance_enabled(false,'trying to pause it')")")/$(has_err "$(A "select public.rabta_owner_set_task_acceptance_enabled(false,'trying to pause it')")")" "1/1"
ok "A5 pause needs a real reason" "$(has_err "$(U $O "select public.rabta_owner_set_task_acceptance_enabled(false,'short')")")" "1"
ok "A1 normal acceptance works; order assigned, task+event created" "$(U $R2 "select (public.rider_accept_task('$E1') is not null)::text")/$(q "select status from delivery_orders where id='$E1'")/$(q "select count(*) from rider_tasks where rider_user_id='$R2'")" "true/assigned/1"
ok "A4 second active task for same rider refused" "$(has_err "$(U $R2 "select public.rider_accept_task('$E2')")")" "1"
U $O "select public.rabta_owner_set_task_acceptance_enabled(false,'Planned maintenance window')" >/dev/null
ok "A1 paused: new acceptance blocked with the pause message; accepted task untouched; audited" "$(U $R3 "select public.rider_accept_task('$E2')" | grep -c 'temporarily paused')/$(q "select status from delivery_orders where id='$E1'")/$(q "select count(*) from admin_audit_log where action='operations.rider_task_acceptance_changed'")" "1/assigned/1"
U $O "select public.rabta_owner_set_task_acceptance_enabled(true,'Maintenance finished')" >/dev/null
ok "A1 resumed: acceptance works again" "$(U $R3 "select (public.rider_accept_task('$E2') is not null)::text")" "true"
# A2 concurrency: two riders race for one order
q "insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000b0a1','a1@x'),('00000000-0000-0000-0000-00000000b0a2','a2@x'); insert into rider_profiles(user_id,full_name,verification_status) values ('00000000-0000-0000-0000-00000000b0a1','RA1','approved'),('00000000-0000-0000-0000-00000000b0a2','RA2','approved')" >/dev/null
( U 00000000-0000-0000-0000-00000000b0a1 "select public.rider_accept_task('$E3')" > "$TMPD/ra1.out" ) & ( U 00000000-0000-0000-0000-00000000b0a2 "select public.rider_accept_task('$E3')" > "$TMPD/ra2.out" ) & wait
ok "A2 two riders race for one order: exactly one wins, loser gets 'no longer available', one task row" "$(cat $TMPD/ra1.out $TMPD/ra2.out | grep -c '^[0-9a-f-]\{36\}$')/$(cat $TMPD/ra1.out $TMPD/ra2.out | grep -c 'no longer available')/$(q "select count(*) from rider_task_orders where order_id='$E3'")" "1/1/1"
# A3 concurrency: pause vs in-flight acceptance
for i in 4 5; do q "insert into delivery_orders(id,order_number,vendor_user_id,customer_name,customer_mobile,pickup_address,delivery_address,status,payment_status) values ('00000000-0000-0000-0000-0000000e000$i','ORD$i','$V','c','1','p','d','pending','paid')" >/dev/null; done
q "insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000b0a3','a3@x'),('00000000-0000-0000-0000-00000000b0a4','a4@x'); insert into rider_profiles(user_id,full_name,verification_status) values ('00000000-0000-0000-0000-00000000b0a3','RA3','approved'),('00000000-0000-0000-0000-00000000b0a4','RA4','approved')" >/dev/null
( $PSQL -d $DB -At -q -c "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000b0a3',false) is not null; begin; select public.rider_accept_task('00000000-0000-0000-0000-0000000e0004') is not null; select pg_sleep(1.5); commit;" > "$TMPD/inflight.out" 2>&1 ) &
sleep 0.5; t0=$(date +%s.%N)
U $O "select public.rabta_owner_set_task_acceptance_enabled(false,'Pause during busy period')" >/dev/null; t1=$(date +%s.%N); wait
ok "A3 pause waited for the in-flight acceptance to finish, then took effect; in-flight task survived" "$(awk -v a=$t0 -v b=$t1 'BEGIN{print (b-a>0.8)?1:0}')/$(grep -c '^t$' $TMPD/inflight.out)/$(q "select status from delivery_orders where id='00000000-0000-0000-0000-0000000e0004'")" "1/2/assigned"
ok "A3 acceptance attempted after the pause is blocked" "$(U 00000000-0000-0000-0000-00000000b0a4 "select public.rider_accept_task('00000000-0000-0000-0000-0000000e0005')" | grep -c 'temporarily paused')" "1"
U $O "select public.rabta_owner_set_task_acceptance_enabled(true,'Resume normal operation')" >/dev/null

# ---------- B: staff protection (pack 09) ----------
ok "B1 second Owner cannot be created or assigned" "$(has_err "$(U $O "select public.rabta_admin_assign_existing_staff('$X','Second Owner','owner',true)")")/$(q "select count(*) from admin_staff where role_key='owner'")" "1/1"
ok "B2 Owner cannot be demoted or deactivated (own or via staff controls)" "$(has_err "$(U $O "select public.rabta_admin_assign_existing_staff('$O','Owner','care',true)")")/$(has_err "$(U $O "select public.rabta_admin_set_staff_active('$O',false)")")" "1/1"
ok "B3 Owner can add departmental staff (audited)" "$(U $O "select public.rabta_admin_assign_existing_staff('$X','New Staff','care',true)" >/dev/null; q "select role_key from admin_staff where user_id='$X'")/$(q "select count(*) from admin_audit_log where action='staff.assignment_changed'")" "care/1"
ok "B4 staff cannot manage staff or elevate themselves" "$(has_err "$(U $C1 "select public.rabta_admin_assign_existing_staff('$C1','Comp One','owner',true)")")/$(has_err "$(U $K "select public.rabta_admin_set_staff_active('$C2',false)")")" "1/1"
ok "B5 unique index blocks a duplicate Owner row even by direct insert" "$(has_err "$(q "insert into admin_staff(user_id,role_key,full_name) values ('$R1','owner','dup')")")" "1"

# ---------- C: incidents lifecycle (04), fraud (08), BI (05) ----------
q "insert into admin_incidents(id,category,severity,description,created_by) values ('00000000-0000-0000-0000-0000000f0001','damage','medium','broken item','$C1'), ('00000000-0000-0000-0000-0000000f0002','fraud_suspicion','medium','suspicious refunds','$C1')" >/dev/null
I1=00000000-0000-0000-0000-0000000f0001; I2=00000000-0000-0000-0000-0000000f0002
ok "C1 trigger records the created event" "$(q "select count(*) from admin_incident_events where incident_id='$I1' and event_type='created'")" "1"
ok "C1 lifecycle guards: cannot jump to fixing/monitoring/closed from open; needs note to resolve" "$(has_err "$(U $C1 "select public.rabta_admin_update_incident_lifecycle('$I1','fixing')")")/$(has_err "$(U $C1 "select public.rabta_admin_update_incident_lifecycle('$I1','closed','x')")")/$(has_err "$(U $C1 "select public.rabta_admin_update_incident_lifecycle('$I1','resolved')")")" "1/1/1"
U $C1 "select public.rabta_admin_update_incident_lifecycle('$I1','investigating'); select public.rabta_admin_update_incident_lifecycle('$I1','fixing'); select public.rabta_admin_update_incident_lifecycle('$I1','monitoring'); select public.rabta_admin_update_incident_lifecycle('$I1','resolved','Fixed and verified'); select public.rabta_admin_update_incident_lifecycle('$I1','closed','Closed')" >/dev/null
ok "C1 full legal lifecycle works with event history and audit; care staff denied" "$(q "select status from admin_incidents where id='$I1'")/$(q "select count(*) from admin_incident_events where incident_id='$I1'")/$(has_err "$(U $K "select public.rabta_admin_update_incident_lifecycle('$I1','open','reopen')")")" "closed/6/1"
ok "C2 fraud review is human-only: needs note for a final decision; no automatic actions on riders/payments" "$(has_err "$(U $C1 "select public.rabta_admin_review_fraud_risk_case('$I2','substantiated','')")")/$(U $C1 "select public.rabta_admin_review_fraud_risk_case('$I2','investigate','looking')" >/dev/null; q "select status from admin_incidents where id='$I2'")/$(q "select count(*) from rider_profiles where verification_status<>'approved' and user_id<>'$RN'")" "1/investigating/0"
ok "C3 Owner BI works (14 metrics); non-owner refused" "$(U $O "select count(*) from public.rabta_owner_bi_summary(current_date-30,current_date)")/$(has_err "$(U $C1 "select * from public.rabta_owner_bi_summary(current_date-30,current_date)")")" "14/1"

echo "RESULT: $pass passed, $fail failed"; $PSQL -d postgres -qc "drop database if exists $DB" >/dev/null 2>&1; [ $fail -eq 0 ]
