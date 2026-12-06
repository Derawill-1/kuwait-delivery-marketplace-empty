#!/usr/bin/env bash
# DB tests for rabta_vendor_api_set_status on a SCRATCH PostgreSQL (never production).
# Usage: PSQL="psql -h /path/sock -p 54329 -U postgres" tests/db/vendor_api_status.test.sh
# Each call runs as its own autocommit statement, exactly as PostgREST/Edge Function would, so a failed call that
# leaves partial state would be visible to the following assertions.
set -u
TMPD="$(mktemp -d)"
DIR="$(cd "$(dirname "$0")" && pwd)"; ROOT="$DIR/../.."
PSQL="${PSQL:?set PSQL}"; DB="rabta_vapi_test"
$PSQL -d postgres -qc "drop database if exists $DB" -c "create database $DB" >/dev/null
P="$PSQL -d $DB -v ON_ERROR_STOP=0 -At -q"
$PSQL -d $DB -q -v ON_ERROR_STOP=1 -f "$DIR/vendor_api_status.stubs.sql" >/dev/null
$PSQL -d $DB -q -v ON_ERROR_STOP=1 -f "${MIGRATION:-$ROOT/supabase/migrations/20261205200000_vendor_api_atomic_status.sql}" >/dev/null || { echo "MIGRATION FAILED"; exit 2; }
pass=0; fail=0
ok(){ if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "PASS $1"; else fail=$((fail+1)); echo "FAIL $1: expected [$3] got [$2]"; fi; }
sql(){ $P -c "$1" 2>&1; }
call(){ # actor vendor status [reason] [expected] -> prints "OK <json>" or "ERR <message>"
  local out reason=null expected=null
  [ -n "${4:-}" ] && reason="\$q\$$4\$q\$"; [ -n "${5:-}" ] && expected="'$5'"
  out=$($PSQL -d $DB -At -q -c "select public.rabta_vendor_api_set_status('$1','$2','$3',$reason,$expected)" 2>&1)
  if echo "$out" | grep -q '^ERROR:'; then echo "ERR $(echo "$out" | head -1 | sed 's/^ERROR:  *//' | cut -c1-200)"; else echo "OK $out"; fi
}
A=00000000-0000-0000-0000-0000000000a1; V=00000000-0000-0000-0000-0000000000b1; X=00000000-0000-0000-0000-0000000000c1
sql "insert into admin_roles values ('owner','{*}'),('rvm','{dashboard.view,vendors.manage,vendors.view}'),('care','{dashboard.view,vendors.view}');
 insert into admin_staff values ('$A','rvm','Ann',true),('00000000-0000-0000-0000-0000000000a2','owner','Owner',true),('00000000-0000-0000-0000-0000000000a3','rvm','Gone',false),('00000000-0000-0000-0000-0000000000a4','care','Care',true);
 insert into vendor_profiles values ('$V','Shop','active');
 insert into vendor_api_accounts(vendor_user_id,status) values ('$V','pending');" >/dev/null
reset(){ sql "delete from notifications; delete from admin_audit_log; delete from vendor_api_credentials; update test_flags set on_=false; update vendor_profiles set account_status='active'; update vendor_api_accounts set status='$1', suspended_at=null, suspension_reason=null, approved_by=null, approved_at=null where vendor_user_id='$V';" >/dev/null; }
status(){ sql "select status from vendor_api_accounts where vendor_user_id='$V'"; }
cnt(){ sql "select count(*) from $1"; }
sql "insert into test_flags values ('notifications'),('admin_audit_log'),('vendor_api_credentials')" >/dev/null

# T1: every (current, target) pair against the lifecycle
for cur in pending active suspended revoked; do for to in active suspended revoked; do
  case "$cur:$to" in pending:active|pending:revoked|active:suspended|active:revoked|suspended:active|suspended:revoked) exp=allow;; *) exp=deny;; esac
  reset $cur; r=$(call $A $V $to)
  if [ $exp = allow ]; then ok "T1 $cur->$to allowed" "$(status)/$(cnt notifications)/$(cnt admin_audit_log)" "$to/1/1"
  else ok "T1 $cur->$to rejected (409, nothing written)" "$(echo "$r" | grep -c 'cannot be changed')/$(status)/$(cnt notifications)/$(cnt admin_audit_log)" "1/$cur/0/0"; fi
done; done
reset revoked; ok "T1 revoked is permanent for Owner too" "$(call 00000000-0000-0000-0000-0000000000a2 $V active | grep -c 'cannot be changed')" "1"

# T2: credentials revoked + notification states the real count
reset active
sql "insert into vendor_api_credentials(vendor_user_id,key_hash,status) values ('$V','h1','active'),('$V','h2','active'); insert into vendor_api_credentials(vendor_user_id,key_hash,status,revoked_at) values ('$V','h3','revoked','2020-01-01');" >/dev/null
call $A $V suspended "Chargeback review" >/dev/null
ok "T2 both active keys revoked" "$(sql "select count(*) from vendor_api_credentials where status='active'")" "0"
ok "T2 already-revoked key untouched" "$(sql "select revoked_at::date from vendor_api_credentials where key_hash='h3'")" "2020-01-01"
ok "T2 notification says 2 keys revoked + reason" "$(sql "select (body like '%Chargeback review%' and body like '%2 active API key(s) were revoked%')::text from notifications")" "true"
ok "T2 audit has from/status/reason/revoked count" "$(sql "select (details->>'from')||','||(details->>'status')||','||(details->>'reason')||','||(details->>'revoked_credentials') from admin_audit_log")" "active,suspended,Chargeback review,2"
ok "T2 suspension fields" "$(sql "select (suspended_at is not null and suspension_reason='Chargeback review')::text from vendor_api_accounts")" "true"

# T3: no keys -> notification never claims revocation
reset active; call $A $V revoked >/dev/null
ok "T3 no keys: body says none, no revoked claim" "$(sql "select (body like '%no active API keys%' and body not like '%were revoked%')::text from notifications")" "true"
# T4: reactivation does not claim revocation and does not resurrect keys
reset suspended; sql "insert into vendor_api_credentials(vendor_user_id,key_hash,status) values ('$V','hx','revoked')" >/dev/null
call $A $V active >/dev/null
ok "T4 reactivation: keys stay revoked, body has no revocation claim, approval recorded" "$(sql "select ((select status from vendor_api_credentials)='revoked' and (select body not like '%revoked%' from notifications) and (select approved_by is not null and suspended_at is null from vendor_api_accounts))::text")" "true"

# T5-T7 failure injection: nothing may be left half-done
for target in notifications admin_audit_log vendor_api_credentials; do
  reset active; sql "insert into vendor_api_credentials(vendor_user_id,key_hash,status) values ('$V','f1','active'),('$V','f2','active')" >/dev/null
  sql "update test_flags set on_=true where name='$target'" >/dev/null
  r=$(call $A $V suspended "x")
  sql "update test_flags set on_=false" >/dev/null
  ok "T5 failure in $target is reported" "$(echo "$r" | grep -c 'injected failure')" "1"
  ok "T5 failure in $target: status unchanged" "$(status)" "active"
  ok "T5 failure in $target: keys still active (revocation rolled back)" "$(sql "select count(*) from vendor_api_credentials where status='active'")" "2"
  ok "T5 failure in $target: no notification, no audit row, suspension fields untouched" "$(cnt notifications)/$(cnt admin_audit_log)/$(sql "select suspended_at is null from vendor_api_accounts")" "0/0/t"
  r=$(call $A $V suspended "retry"); ok "T5 failure in $target: a plain retry then succeeds" "$(echo "$r" | cut -c1-2)/$(status)" "OK/suspended"
done

# T8 authorization
reset active
for who in 00000000-0000-0000-0000-0000000000a3:inactive 00000000-0000-0000-0000-0000000000a4:no_permission 00000000-0000-0000-0000-0000000000ff:not_admin; do
  r=$(call ${who%%:*} $V suspended); ok "T8 ${who##*:} rejected" "$(echo "$r" | grep -c 'ERR')/$(status)/$(cnt admin_audit_log)/$(cnt notifications)" "1/active/0/0"
done
ok "T8 wildcard (owner) role allowed" "$(call 00000000-0000-0000-0000-0000000000a2 $V suspended | cut -c1-2)" "OK"
# T9 privileges: only service_role may execute
reset active
for role in anon authenticated; do
  out=$($PSQL -d $DB -At -q -c "set role $role; select public.rabta_vendor_api_set_status('$A','$V','suspended')" 2>&1); ok "T9 $role cannot execute" "$(echo "$out" | grep -c 'permission denied')/$(status)" "1/active"
done
out=$($PSQL -d $DB -At -q -c "set role service_role; select (public.rabta_vendor_api_set_status('$A','$V','suspended'))->>'status'" 2>&1 | tail -1); ok "T9 service_role can execute" "$out" "suspended"
# T10 input / state validation
reset active
ok "T10 stale expected_status -> conflict, unchanged" "$(call $A $V suspended '' pending | grep -c 'changed to active while you were deciding')/$(status)" "1/active"
ok "T10 invalid status 'pending' rejected" "$(call $A $V pending | grep -c 'Invalid API account status')" "1"
ok "T10 unknown vendor -> 404 message" "$(call $A $X suspended | grep -c 'no API application')" "1"
reset suspended; sql "update vendor_profiles set account_status='suspended'" >/dev/null
ok "T10 activation blocked while Vendor not active; unchanged" "$(call $A $V active | grep -c 'must be approved and active')/$(status)/$(cnt notifications)" "1/suspended/0"
ok "T10 matching expected_status accepted" "$(reset active; call $A $V suspended '' active | cut -c1-2)" "OK"

# T11 concurrency: two Admins decide on the same account at the same moment
for mode in plain stale; do
  reset active; sql "insert into vendor_api_credentials(vendor_user_id,key_hash,status) values ('$V','c1','active'),('$V','c2','active')" >/dev/null
  exp1=null; [ $mode = stale ] && exp1="'active'"
  ( $PSQL -d $DB -At -q -c "begin; select 'A:'||((public.rabta_vendor_api_set_status('$A','$V','suspended',null,$exp1))->>'status'); select pg_sleep(1.5); commit;" > "$TMPD/ca.out" 2>&1 ) &
  sleep 0.4; t0=$(date +%s.%N)
  rb=$($PSQL -d $DB -At -q -c "select 'B:'||((public.rabta_vendor_api_set_status('$A','$V','suspended',null,$exp1))->>'status')" 2>&1); t1=$(date +%s.%N); wait
  ok "T11[$mode] winner A committed" "$(grep -c 'A:suspended' "$TMPD/ca.out")" "1"
  ok "T11[$mode] loser B waited for A's lock then was rejected" "$(echo "$rb" | grep -c 'ERROR')/$(awk -v a=$t0 -v b=$t1 'BEGIN{print (b-a>0.8)?1:0}')" "1/1"
  ok "T11[$mode] exactly one status change recorded (1 audit, 1 notification, 2 keys revoked once)" "$(cnt admin_audit_log)/$(cnt notifications)/$(sql "select count(*) from vendor_api_credentials where status='revoked'")" "1/1/2"
done
# T11c: two different legal decisions racing (suspend vs revoke) apply in order, never both from 'active'
reset active
( $PSQL -d $DB -At -q -c "begin; select public.rabta_vendor_api_set_status('$A','$V','suspended'); select pg_sleep(1.2); commit;" >/dev/null 2>&1 ) &
sleep 0.4; $PSQL -d $DB -At -q -c "select public.rabta_vendor_api_set_status('$A','$V','revoked')" >/dev/null 2>&1; wait
ok "T11c suspend then revoke serialised: final revoked, audit chain active>suspended>revoked" "$(status)/$(sql "select string_agg((details->>'from')||'>'||(details->>'status'), ',' order by created_at) from admin_audit_log")" "revoked/active>suspended,suspended>revoked"

echo "RESULT: $pass passed, $fail failed"; $PSQL -d postgres -qc "drop database if exists $DB" >/dev/null; [ $fail -eq 0 ]
