import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const has = (path, pattern, label) => assert.match(read(path), pattern, label);
const lacks = (path, pattern, label) => assert.doesNotMatch(read(path), pattern, label);

for (const role of ['rider', 'vendor', 'admin']) {
  assert.ok(existsSync(`public/icons/rabta-${role}-192.png`), `Missing ${role} launcher icon`);
  assert.ok(existsSync(`public/icons/rabta-${role}-512.png`), `Missing ${role} high-resolution icon`);
}
for (const role of ['rider', 'vendor', 'admin']) {
  assert.ok(existsSync(`rabta-native/assets/icon-${role}.png`), `Missing ${role} native app icon`);
  assert.ok(existsSync(`rabta-native/assets/adaptive-${role}.png`), `Missing ${role} Android adaptive icon`);
}
assert.ok(existsSync('public/icons/rabta-master.svg'), 'Missing shared RABTA master logo');

has('src/main.tsx', /RiderSplash role="rider"/, 'Rider route must show its branded splash');
has('src/main.tsx', /RiderSplash role="vendor"/, 'Vendor route must show its branded splash');
has('src/main.tsx', /RiderSplash role="admin"/, 'Admin route must show its branded splash');

has('src/RiderApp.tsx', /useAutoTranslate\(language\)/, 'Rider must apply Arabic translation');
has('src/RiderApp.tsx', /rider_accept_task/, 'Rider task acceptance RPC must be wired');
has('src/RiderApp.tsx', /LanguageToggle language=\{language\}/, 'Rider language control must be in Account');
has('src/RiderScreens.tsx', /rider_task_history/, 'Rider history must load from its history RPC');
has('src/RiderScreens.tsx', /amount: null/, 'History fallback must not fabricate zero earnings');
has('src/RiderScreens.tsx', /rider-account-preferences/, 'Rider account preferences section must exist');

has('src/VendorApp.tsx', /createOrder/, 'Vendor single-order creation must be wired');
has('src/VendorApp.tsx', /createBulkOrders/, 'Vendor bulk-order creation must be wired');
has('src/VendorApp.tsx', /"Clothing\/Fashion"[\s\S]*"Footwear"[\s\S]*"Beauty"[\s\S]*"Books"[\s\S]*"Food"[\s\S]*"Other"/, 'Vendor categories must match the approved RABTA category list');
assert.ok(existsSync('playwright.config.ts'), 'Missing Playwright browser-test configuration');
assert.ok(existsSync('tests/e2e/portal-smoke.spec.ts'), 'Missing portal browser smoke tests');
assert.ok(existsSync('supabase/migrations/20261130064204_lock_down_trigger_function_execution.sql'), 'Missing database function hardening migration');
has('src/VendorApp.tsx', /vendor-account-controls/, 'Vendor language and sign-out controls must be in Account');
lacks('src/VendorApp.tsx', /vendor-nav-item vendor-signout/, 'Vendor sign-out must not remain in primary navigation');

has('src/AdminApp.tsx', /rider_name/, 'Admin operations queue must display the assigned rider');
has('src/AdminApp.tsx', /await load\(\);setNotice\(success\)/, 'Admin action feedback must survive a successful refresh');
has('src/AdminApp.tsx', /section==='Account'/, 'Admin must have an Account section');
has('src/AdminApp.tsx', /className="admin-summary-card".*?onClick=/s, 'Admin dashboard metric cards must navigate');
has('src/AdminApp.tsx', /window\.setTimeout\(\(\)=>void load\(section\),250\)/, 'Admin search must debounce and refresh');

// Dispute/recovery controls must use server-authorized, GPS-verified workflows.
has('rabta-native/src/screens/RiderDashboard.tsx', /rider_task_events/, 'Native Rider history must load its own task decision events');
has('rabta-native/src/screens/RiderDashboard.tsx', /Customer already picked up order/, 'Rider vendor dispute must include the customer-already-collected reason');
has('rabta-native/src/screens/RiderDashboard.tsx', /Vendor does not want to prepare order/, 'Rider vendor dispute must include the vendor-refuses-preparation reason');
lacks('rabta-native/src/screens/RiderDashboard.tsx', /supabase\.rpc\(['"]rider_(?:pickup_stop|skip_stop|complete_stop)['"]/, 'Native Rider must route all stop actions through GPS verification');
has('src/RiderApp.tsx', /rider_verified_stop_action/, 'Legacy web Rider stop actions must use GPS-verified RPC');
has('src/RiderApp.tsx', /rider_location_exception_status/, 'Legacy web Rider must retry authorized one-time GPS exceptions');
has('src/RiderApp.tsx', /rider_request_location_exception/, 'Legacy web Rider must send GPS failures to Customer Care');
lacks('src/RiderApp.tsx', /supabase\.rpc\(["']rider_(?:pickup_stop|skip_stop|complete_stop)["']/, 'Legacy web Rider must not call stop RPCs revoked from authenticated clients');
has('src/AdminApp.tsx', /rabta_admin_review_vendor_dispute/, 'Admin must expose vendor dispute decisions');
has('src/AdminApp.tsx', /rabta_admin_vendor_dispute_contact/, 'Admin must expose a secure Call Vendor action');
has('supabase/migrations/20261204170000_vendor_dispute_review_and_false_claim_suspension.sql', /rider_vendor_dispute_requests/, 'Vendor dispute request table migration must exist');
has('supabase/migrations/20261204170000_vendor_dispute_review_and_false_claim_suspension.sql', /reject_false_claim/, 'Vendor dispute false-claim decision must be audited');
has('supabase/migrations/20261204260000_recovery_pickup_uses_handover_geofence.sql', /replacement_task_id=p_task_id/, 'Recovery pickup must verify GPS at the Rider handover location');
has('supabase/migrations/20261204230000_validate_location_exception_skip_reasons.sql', /Vendor does not want to prepare order/, 'GPS exception retry must accept only the approved vendor-stage skip reasons');
has('supabase/migrations/20261204180000_admin_vendor_dispute_contact_action.sql', /vendor_contact_attempt_count/, 'Vendor call attempts must be recorded');
has('rabta-native/src/screens/RiderDashboard.tsx', /rider_request_emergency_support/, 'Rider emergencies must submit the current location to Customer Care');
has('rabta-native/src/screens/RiderDashboard.tsx', /pre_arrival/, 'Rider must have a pre-arrival emergency path');
has('rabta-native/src/screens/RiderDashboard.tsx', /post_pickup/, 'Rider must have a post-pickup emergency path');
has('src/AdminApp.tsx', /rabta_admin_review_rider_emergency/, 'Admin must expose emergency decisions');
has('src/AdminApp.tsx', /Open Rider location/, 'Admin must be able to open the Rider emergency location');
has('supabase/migrations/20261204190000_rider_emergency_support_requests.sql', /delivery_deadline_at/, 'Emergency extra time must update a server-side delivery deadline');
has('supabase/migrations/20261204190000_rider_emergency_support_requests.sql', /current_location_link/, 'Emergency cases must retain a current location link');
has('rabta-native/src/screens/RiderDashboard.tsx', /rider_accept_recovery_task/, 'Rider must be able to accept published recovery tasks');
has('rabta-native/src/screens/RiderDashboard.tsx', /rider_confirm_recovery_handover/, 'Both Riders must confirm physical recovery handover');
has('rabta-native/src/screens/RiderDashboard.tsx', /pickup_contact_phone/, 'Replacement Rider must contact the original Rider at handover');
has('src/AdminApp.tsx', /rabta_admin_create_recovery_job/, 'Admin must publish approved recovery tasks with an explicit earnings split');
has('src/AdminAuditList.tsx', /Related order/, 'Admin audit history must identify the related delivery order');
has('src/AdminAuditList.tsx', /rider\.emergency_reviewed/, 'Admin audit history must label Rider emergency decisions');
has('supabase/migrations/20261204200000_rider_recovery_dispatch_handover_and_earning_split.sql', /recovery-original:/, 'Original Rider recovery earnings must be idempotent');
has('supabase/migrations/20261204200000_rider_recovery_dispatch_handover_and_earning_split.sql', /recovery-replacement:/, 'Replacement Rider recovery earnings must be idempotent');
has('supabase/migrations/20261204200000_rider_recovery_dispatch_handover_and_earning_split.sql', /rider_recovery_one_active_job_per_order/, 'Only one active recovery job may exist per order');
has('supabase/migrations/20261204220000_vendor_closed_return_customer_care_instructions.sql', /rider_report_vendor_closed_on_return/, 'Rider must request Customer Care instructions when the vendor is closed on return');
has('supabase/migrations/20261204220000_vendor_closed_return_customer_care_instructions.sql', /rabta_admin_reply_vendor_closed_return/, 'Admin must be able to send vendor-closed return instructions');
has('supabase/migrations/20261204210000_customer_return_reason_expansion.sql', /customer_wrong_contact_number/, 'Customer-stage return must include incorrect contact number reason');
has('supabase/migrations/20261204240000_hide_jobs_during_rider_suspension.sql', /suspended_until/, 'Suspended Riders must not receive new delivery jobs');
assert.ok(existsSync('tests/db/rider_emergency_support.test.sql'), 'Missing emergency workflow database regression test');
assert.ok(existsSync('tests/db/rider_recovery_dispatch.test.sql'), 'Missing recovery workflow database regression test');
assert.ok(existsSync('tests/db/vendor_closed_return.test.sql'), 'Missing vendor-closed return database regression test');
has('rabta-native/app.config.ts', /icon-rider\.png/, 'Rider native launcher icon must be configured');
has('rabta-native/app.config.ts', /icon-vendor\.png/, 'Vendor native launcher icon must be configured');
has('rabta-native/app.config.ts', /icon-admin\.png/, 'Admin native launcher icon must be configured');

console.log('RABTA source audit passed: role routes, logos, splash screens, Arabic, Account controls, GPS-verified Rider actions, disputes, emergency recovery, Customer Care history and Android icons.');
