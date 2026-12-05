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

has('rabta-native/app.config.ts', /icon-rider\.png/, 'Rider native launcher icon must be configured');
has('rabta-native/app.config.ts', /icon-vendor\.png/, 'Vendor native launcher icon must be configured');
has('rabta-native/app.config.ts', /icon-admin\.png/, 'Admin native launcher icon must be configured');

// Stage 11: cancelled-orders review must exist on web and native, use the server RPCs, and never reopen an order.
has('src/AdminApp.tsx', /<AdminCancelledOrders/, 'Web Admin must mount the cancelled-orders screen');
has('src/AdminCancelledOrders.tsx', /rabta_admin_create_replacement_order/, 'Web cancelled-orders screen must create replacements through the server RPC');
has('src/AdminCancelledOrders.tsx', /validateCaseUpdate/, 'Web cancelled-orders screen must require a resolution note');
has('rabta-native/src/screens/AdminDashboard.tsx', /<CancelledOrdersPanel/, 'Native Admin must mount the cancelled-orders panel');
has('rabta-native/src/screens/AdminDashboard.tsx', /rabta_admin_resolve_cancelled_order/, 'Native cancelled-orders panel must resolve through the server RPC');
lacks('src/AdminCancelledOrders.tsx', /status:\s*'pending'|update\(\{\s*status/, 'Cancelled orders must never be reactivated from the client');
has('supabase/migrations/20261204160000_admin_cancelled_orders_cases.sql', /A replacement order was already created/, 'Replacement creation must be one-time');

console.log('RABTA source audit passed: role routes, logos, splash screens, Arabic, Account controls, order actions, history integrity, Admin actions and Android icons.');
