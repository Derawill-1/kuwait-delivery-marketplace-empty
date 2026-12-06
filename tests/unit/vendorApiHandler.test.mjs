// Unit tests for supabase/functions/vendor-api/handler.ts. They run under Node (no Deno runtime is available in CI here);
// the handler has no Deno-specific imports, and index.ts (Deno/Supabase wiring) is covered by the static checks at the end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHandler } from '../../supabase/functions/vendor-api/handler.ts';

const ADMIN = '11111111-1111-4111-8111-111111111111';
const VENDOR = '22222222-2222-4222-8222-222222222222';
const KEY = 'rabta_live_' + 'k'.repeat(40);

// Minimal query-builder fake: records every operation and answers through a per-test resolver.
function makeDb(resolve) {
  const log = [];
  const db = {
    log,
    rpcCalls: [],
    from(table) {
      const q = { table, op: 'select', filters: [], payload: null };
      const b = {
        select() { return b; }, order() { return b; }, in(c, v) { q.filters.push(['in', c, v]); return b; },
        eq(c, v) { q.filters.push(['eq', c, v]); return b; },
        insert(p) { q.op = 'insert'; q.payload = p; return b; },
        update(p) { q.op = 'update'; q.payload = p; return b; },
        maybeSingle() { q.single = 'maybe'; return run(); }, single() { q.single = 'one'; return run(); },
        then(res, rej) { return run().then(res, rej); },
      };
      const run = () => { log.push(q); return Promise.resolve(resolve(q) ?? { data: null, error: null }); };
      return b;
    },
    rpc(name, args) { db.rpcCalls.push({ name, args }); return Promise.resolve(db.rpcResult ? db.rpcResult(name, args) : { data: null, error: null }); },
  };
  return db;
}
const staff = (over = {}) => ({ user_id: ADMIN, role_key: 'rvm', full_name: 'Ann', is_active: true, ...over });
function adminResolver({ s = staff(), perms = ['vendors.manage'] } = {}) {
  return (q) => {
    if (q.table === 'admin_staff') return { data: s, error: null };
    if (q.table === 'admin_roles') return { data: { permissions: perms }, error: null };
    return { data: null, error: null };
  };
}
function setup({ resolve = adminResolver(), user = { id: ADMIN }, userError = null, rpcResult } = {}) {
  const db = makeDb(resolve); if (rpcResult) db.rpcResult = rpcResult;
  const tokens = [];
  const handle = createHandler({ adminDb: db, getUser: async (t) => { tokens.push(t); return { data: { user }, error: userError }; } });
  return { db, handle, tokens };
}
const post = (body, headers = { Authorization: 'Bearer good-token' }, path = '/functions/v1/vendor-api') =>
  new Request('https://x.test' + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const read = async (r) => ({ status: r.status, body: await r.json() });
const setStatus = (over = {}) => ({ action: 'admin_set_status', vendor_user_id: VENDOR, status: 'suspended', ...over });
const OK_RPC = { data: { vendor_user_id: VENDOR, status: 'suspended', previous_status: 'active', revoked_credentials: 2, notified: true, audited: true }, error: null };

test('authorised Admin: one RPC call carries actor from the VERIFIED session, never from the request body', async () => {
  const { db, handle, tokens } = setup({ rpcResult: () => OK_RPC });
  const r = await read(await handle(post(setStatus({ reason: 'Chargebacks', expected_status: 'active', actor: 'evil', p_actor: 'evil' }))));
  assert.equal(r.status, 200);
  assert.deepEqual(tokens, ['good-token']);
  assert.equal(db.rpcCalls.length, 1);
  assert.deepEqual(db.rpcCalls[0], { name: 'rabta_vendor_api_set_status', args: { p_actor: ADMIN, p_vendor: VENDOR, p_status: 'suspended', p_reason: 'Chargebacks', p_expected_status: 'active' } });
  assert.deepEqual(r.body, { account: { vendor_user_id: VENDOR, status: 'suspended' }, previous_status: 'active', revoked_credentials: 2, notified: true });
});

test('the function performs NO separate writes for a status change (atomicity lives in the database)', async () => {
  const { db, handle } = setup({ rpcResult: () => OK_RPC });
  await handle(post(setStatus()));
  const writes = db.log.filter((q) => q.op !== 'select');
  assert.deepEqual(writes, [], 'no insert/update outside the RPC');
  assert.ok(!db.log.some((q) => ['notifications', 'admin_audit_log', 'vendor_api_credentials', 'vendor_api_accounts'].includes(q.table)));
});

test('missing Authorization header -> 403, no database access, no RPC', async () => {
  const { db, handle } = setup();
  const r = await read(await handle(post(setStatus(), {})));
  assert.equal(r.status, 403); assert.match(r.body.error.message, /Sign in is required/);
  assert.equal(db.rpcCalls.length, 0); assert.equal(db.log.length, 0);
});

for (const [name, opts] of [
  ['auth.getUser returns an error (expired/forged/revoked session)', { user: null, userError: { message: 'invalid JWT' } }],
  ['auth.getUser returns no user', { user: null }],
]) {
  test(`invalid session: ${name} -> 403, nothing read or written`, async () => {
    const { db, handle, tokens } = setup(opts);
    const r = await read(await handle(post(setStatus(), { Authorization: 'Bearer forged' })));
    assert.equal(r.status, 403); assert.match(r.body.error.message, /session is invalid or expired/);
    assert.deepEqual(tokens, ['forged']);
    assert.equal(db.rpcCalls.length, 0); assert.equal(db.log.length, 0);
  });
}

for (const [name, resolve] of [
  ['not an Admin', adminResolver({ s: null })],
  ['inactive Admin', adminResolver({ s: staff({ is_active: false }) })],
  ['Admin role without vendors.manage (view only)', adminResolver({ perms: ['vendors.view', 'dashboard.view'] })],
]) {
  test(`unauthorised: ${name} -> 403 and the RPC is never reached`, async () => {
    const { db, handle } = setup({ resolve });
    const r = await read(await handle(post(setStatus())));
    assert.equal(r.status, 403);
    assert.equal(db.rpcCalls.length, 0);
  });
}
test('wildcard Owner role is authorised', async () => {
  const { db, handle } = setup({ resolve: adminResolver({ perms: ['*'] }), rpcResult: () => OK_RPC });
  assert.equal((await handle(post(setStatus()))).status, 200); assert.equal(db.rpcCalls.length, 1);
});

for (const [name, body] of [
  ['unknown status', setStatus({ status: 'pending' })],
  ['empty status', setStatus({ status: '' })],
  ['malformed vendor id', setStatus({ vendor_user_id: "x'; drop table" })],
  ['missing vendor id', { action: 'admin_set_status', status: 'active' }],
]) {
  test(`invalid input (${name}) -> 400 and no RPC`, async () => {
    const { db, handle } = setup();
    const r = await read(await handle(post(body)));
    assert.equal(r.status, 400); assert.equal(db.rpcCalls.length, 0);
  });
}

// Database error mapping. "Notification failure" and "audit failure" are database-side failures inside the transaction:
// the RPC returns an error and (proved by tests/db/vendor_api_status.test.sh) everything has been rolled back.
const dbError = (code, message) => ({ data: null, error: { code, message } });
for (const [code, status, expectCode, message] of [
  ['RA403', 403, 'FORBIDDEN', 'Your Admin role does not have permission for this action.'],
  ['RA404', 404, 'NOT_FOUND', 'This vendor has no API application.'],
  ['RA409', 409, 'CONFLICT', 'An API integration that is revoked cannot be changed to active.'],
  ['RA409', 409, 'CONFLICT', 'The API status changed to suspended while you were deciding. Refresh and review before acting.'],
  ['RA422', 422, 'INVALID', 'The Vendor account must be approved and active before API access can be enabled.'],
]) {
  test(`RPC ${code} -> HTTP ${status}: ${message.slice(0, 40)}`, async () => {
    const { handle } = setup({ rpcResult: () => dbError(code, message) });
    const r = await read(await handle(post(setStatus({ status: 'active' }))));
    assert.equal(r.status, status); assert.equal(r.body.error.code, expectCode); assert.equal(r.body.error.message, message);
  });
}
for (const [label, err] of [
  ['notification insert failed inside the transaction', dbError('23502', 'null value in column "title" of relation "notifications" violates not-null constraint')],
  ['audit insert failed inside the transaction', dbError('42501', 'permission denied for table admin_audit_log')],
  ['key revocation failed inside the transaction', dbError('40001', 'could not serialize access')],
  ['network/PostgREST error without a code', { data: null, error: { message: 'fetch failed' } }],
]) {
  test(`unexpected database failure (${label}) -> 500 "not changed", no leaked internals, no partial-failure advice, no other writes`, async () => {
    const { db, handle } = setup({ rpcResult: () => err });
    const r = await read(await handle(post(setStatus())));
    assert.equal(r.status, 500); assert.equal(r.body.error.code, 'NOT_CHANGED');
    assert.match(r.body.error.message, /not changed and nothing was recorded/);
    assert.doesNotMatch(r.body.error.message, /revoked|notified|PARTIAL|constraint|table|permission denied/i, 'never claims revocation/notification; never leaks SQL details');
    assert.equal(db.log.filter((q) => q.op !== 'select').length, 0);
    assert.equal(db.rpcCalls.length, 1, 'no compensating or retry writes');
  });
}
test('an RPC that throws (transport failure) is still a clean error response', async () => {
  const { handle } = setup({ rpcResult: () => { throw new Error('socket hang up'); } });
  const r = await read(await handle(post(setStatus())));
  assert.ok(r.status >= 400); assert.ok(r.body.error);
});

// ---- order intake must remain disabled; API-key routes unchanged
const keyResolver = ({ globalOn = 1, cred = { id: 'c1', vendor_user_id: VENDOR, status: 'active', expires_at: null }, account = { vendor_user_id: VENDOR, status: 'active' }, vendor = { user_id: VENDOR, business_name: 'S', account_status: 'active' } } = {}) => (q) => {
  if (q.table === 'platform_settings') return { data: { setting_value: globalOn }, error: null };
  if (q.table === 'vendor_api_credentials' && q.op === 'select') return { data: cred, error: null };
  if (q.table === 'vendor_api_accounts') return { data: account, error: null };
  if (q.table === 'vendor_profiles') return { data: vendor, error: null };
  return { data: null, error: null };
};
test('POST /v1/orders with a valid active key still returns 503 ORDER_INTAKE_NOT_ENABLED and creates nothing', async () => {
  const { db, handle } = setup({ resolve: keyResolver() });
  const r = await read(await handle(post({ items: [] }, { Authorization: `Bearer ${KEY}` }, '/functions/v1/vendor-api/v1/orders')));
  assert.equal(r.status, 503); assert.equal(r.body.error.code, 'ORDER_INTAKE_NOT_ENABLED');
  assert.ok(!db.log.some((q) => q.table === 'delivery_orders'));
  assert.equal(db.rpcCalls.length, 0);
});
test('GET /v1/orders is also 503; /v1/account reports order_intake_enabled=false', async () => {
  const { handle } = setup({ resolve: keyResolver() });
  const g = await handle(new Request('https://x.test/functions/v1/vendor-api/v1/orders', { headers: { Authorization: `Bearer ${KEY}` } }));
  assert.equal(g.status, 503);
  const a = await read(await handle(post({}, { Authorization: `Bearer ${KEY}` }, '/functions/v1/vendor-api/v1/account')));
  assert.equal(a.status, 200); assert.equal(a.body.order_intake_enabled, false);
});
test('API keys: revoked credential and globally-disabled API are refused', async () => {
  let r = await read(await setup({ resolve: keyResolver({ cred: { id: 'c1', vendor_user_id: VENDOR, status: 'revoked' } }) }).handle(post({}, { Authorization: `Bearer ${KEY}` }, '/x/v1/orders')));
  assert.equal(r.status, 403);
  r = await read(await setup({ resolve: keyResolver({ globalOn: 0 }) }).handle(post({}, { Authorization: `Bearer ${KEY}` }, '/x/v1/orders')));
  assert.equal(r.status, 403); assert.match(r.body.error.message, /disabled/);
  r = await read(await setup({ resolve: keyResolver({ account: { vendor_user_id: VENDOR, status: 'suspended' } }) }).handle(post({}, { Authorization: `Bearer ${KEY}` }, '/x/v1/orders')));
  assert.equal(r.status, 403);
});

// ---- other actions unchanged
test('admin_list still requires a vendors/finance permission', async () => {
  const denied = setup({ resolve: adminResolver({ perms: ['orders.view'] }) });
  assert.equal((await denied.handle(post({ action: 'admin_list' }))).status, 403);
});
test('top-up actions stay disabled; unknown actions are rejected', async () => {
  const s = setup({ resolve: adminResolver({ perms: ['*'] }) });
  assert.equal((await s.handle(post({ action: 'admin_review_topup' }))).status, 409);
  assert.equal((await s.handle(post({ action: 'something_else' }))).status, 404);
  assert.equal((await s.handle(new Request('https://x.test/f', { method: 'PUT' }))).status, 405);
  assert.equal((await s.handle(new Request('https://x.test/f', { method: 'OPTIONS' }))).status, 200);
});

// ---- static checks on the deployed wiring (index.ts) and handler
test('verify_jwt stays safe: every session-authenticated action is verified via auth.getUser(token); no local JWT decoding', () => {
  const idx = readFileSync(new URL('../../supabase/functions/vendor-api/index.ts', import.meta.url), 'utf8');
  const h = readFileSync(new URL('../../supabase/functions/vendor-api/handler.ts', import.meta.url), 'utf8');
  assert.match(idx, /auth\.getUser\(token\)/);
  assert.match(h, /ctx\.getUser\(token\)/);
  for (const src of [idx, h]) assert.doesNotMatch(src, /atob\(|jwt-decode|JSON\.parse\(.*split\('\.'\)/);
  assert.doesNotMatch(h, /PARTIAL_FAILURE/);
  assert.doesNotMatch(h, /Check the account and retry/);
  // the handler resolves the actor only from the verified user object
  assert.match(h, /p_actor: user\.id/);
  assert.doesNotMatch(h, /p_actor: body/);
});

test('both Admin clients (web and native) send expected_status with every admin_set_status request', () => {
  const web = readFileSync(new URL('../../src/AdminApiManagement.tsx', import.meta.url), 'utf8');
  const native = readFileSync(new URL('../../rabta-native/src/screens/AdminDashboard.tsx', import.meta.url), 'utf8');
  assert.match(web, /action:"admin_set_status",vendor_user_id:a\.vendor_user_id,status:to,expected_status:a\.status/);
  assert.match(native, /action:'admin_set_status',vendor_user_id:vendorId,status,expected_status:expectedStatus/);
  for (const st of ['active', 'suspended', 'revoked']) assert.ok(native.includes(`updateApiAccount(a.vendor_user_id,'${st}',a.status)`), st);
});
