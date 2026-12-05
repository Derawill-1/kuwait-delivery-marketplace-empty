import test from 'node:test';
import assert from 'node:assert/strict';
import { pickBestFix, classifyFix, parseGeofenceMessage, kindFromServerMessage, describeLocationFailure, allowsCustomerCare } from '../../rabta-native/src/lib/riderLocation.ts';
import { isProfileComplete, changedProfileFields, hasProfileChanges, filterNationalities, nationalityLabel } from '../../rabta-native/src/lib/riderProfile.ts';

test('best fix is the smallest positive accuracy; unusable fixes are ignored', () => {
  const fixes = [{ accuracy: 40 }, { accuracy: null }, { accuracy: 0 }, { accuracy: 12 }, { accuracy: NaN }];
  assert.equal(pickBestFix(fixes).accuracy, 12);
  assert.equal(pickBestFix([{ accuracy: null }]), null);
  assert.equal(pickBestFix([]), null);
});

test('accuracy classification separates unavailable from poor', () => {
  assert.equal(classifyFix(null), 'accuracy_unavailable');
  assert.equal(classifyFix(0), 'accuracy_unavailable');
  assert.equal(classifyFix(51, 50), 'accuracy_poor');
  assert.equal(classifyFix(50, 50), 'ok');
});

test('server geofence message yields measured distance and radius', () => {
  const msg = 'Location verification failed. Distance: 143 m; required radius: 100 m. Request Customer Care authorization.';
  assert.deepEqual(parseGeofenceMessage(msg), { distanceM: 143, radiusM: 100 });
  assert.equal(kindFromServerMessage(msg), 'outside_radius');
  assert.equal(kindFromServerMessage('GPS could not be verified. Request Customer Care authorization before continuing.'), 'accuracy_poor');
  assert.equal(kindFromServerMessage('something else'), 'unknown');
});

test('messages distinguish GPS off, weak signal and distance, with numbers', () => {
  assert.match(describeLocationFailure('services_off'), /turned off/);
  assert.match(describeLocationFailure('accuracy_poor', { accuracyM: 83.4, maxAccuracyM: 50 }), /83 m.*50 m/);
  assert.match(describeLocationFailure('outside_radius', { distanceM: 143, radiusM: 100 }), /143 m.*100 m/);
  assert.equal(allowsCustomerCare('services_off'), false);
  assert.equal(allowsCustomerCare('outside_radius'), true);
});

const full = { full_name: 'A B', civil_id_number: '123', nationality: 'Kuwaiti', whatsapp_mobile: '5', vehicle_type: 'Car', vehicle_registration: 'X1' };
test('profile completeness and real-change detection', () => {
  assert.equal(isProfileComplete(full), true);
  assert.equal(isProfileComplete({ ...full, nationality: ' ' }), false);
  assert.equal(hasProfileChanges(full, { ...full, full_name: '  A B  ' }), false);
  assert.deepEqual(changedProfileFields(full, { ...full, vehicle_registration: 'Z9 ' }), { vehicle_registration: 'Z9' });
});

test('nationality search works in English and Arabic, tolerant of hamza/diacritics', () => {
  assert.deepEqual(filterNationalities('egy').map(n => n.en), ['Egyptian']);
  assert.ok(filterNationalities('اردن').some(n => n.en === 'Jordanian'));
  assert.ok(filterNationalities('إماراتي').some(n => n.en === 'Emirati'));
  assert.equal(filterNationalities('').length > 25, true);
  assert.equal(nationalityLabel('indian', 'ar'), 'هندي');
  assert.equal(nationalityLabel('Atlantean', 'ar'), 'Atlantean');
});

import { validPoints, pointsKey, osrmPath, haversineM } from '../../rabta-native/src/lib/mapModel.ts';
test('map keeps full coordinate precision and drops invalid points', () => {
  const pts = [{ lat: 29.37591234567, lng: 47.97741234567, label: 'A' }, { lat: null, lng: 1, label: 'B' }, { lat: 120, lng: 1, label: 'C' }];
  const v = validPoints(pts);
  assert.equal(v.length, 1);
  assert.equal(v[0].lat, 29.37591234567);
  assert.equal(osrmPath([{ lat: 29.1, lng: 47.2 }, { lat: 29.3, lng: 47.4 }]), '47.2,29.1;47.4,29.3');
  assert.equal(osrmPath([{ lat: 1, lng: 1 }]), null);
});
test('map key is stable for identical content and changes when a point moves', () => {
  const f = { selectable: false, route: true, rtl: false, dark: false, lang: 'en' };
  const a = [{ lat: 1, lng: 2, label: 'x' }];
  assert.equal(pointsKey(a, f), pointsKey([{ lat: 1, lng: 2, label: 'x' }], f));
  assert.notEqual(pointsKey(a, f), pointsKey([{ lat: 1.000001, lng: 2, label: 'x' }], f));
});
test('haversine is about 111 km per degree of latitude', () => {
  const d = haversineM({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
  assert.ok(d > 111000 && d < 111400);
});

import { shouldSearch, toResult, createLatest, inKuwait, normalizeTerm } from '../../rabta-native/src/lib/addressSearch.ts';
import { orderMoney, returnRefundNote, buildLedger, filterLedger, paymentStatusLabel, visibleDetails } from '../../rabta-native/src/lib/vendorFinance.ts';
import { verificationInfo, apiStatusInfo } from '../../rabta-native/src/lib/vendorStatus.ts';

test('address search: short or repeated terms do not search; whitespace is normalised', () => {
  assert.equal(shouldSearch('ab', null), false);
  assert.equal(shouldSearch('  Salmiya   block 3 ', null), true);
  assert.equal(shouldSearch('Salmiya block 3', 'Salmiya block 3'), false);
  assert.equal(normalizeTerm('  a   b '), 'a b');
});
test('address result keeps full-precision coordinates and rejects invalid ones', () => {
  const r = toResult({ place_id: 1, display_name: 'X', lat: '29.378586123456', lon: '47.990341654321', address: { suburb: 'Salmiya', road: 'Salem St', house_number: '4' } });
  assert.equal(r.lat, 29.378586123456); assert.equal(r.lng, 47.990341654321);
  assert.deepEqual([r.area, r.street, r.building], ['Salmiya', 'Salem St', '4']);
  assert.equal(toResult({ place_id: 2, display_name: 'Y', lat: 'x', lon: '1' }), null);
  assert.equal(inKuwait(29.3, 47.9), true); assert.equal(inKuwait(6.4, 8.0), false);
});
test('only the latest address request is current', () => {
  const l = createLatest(); const a = l.next(); const b = l.next();
  assert.equal(l.isCurrent(a), false); assert.equal(l.isCurrent(b), true);
});

const order = { id: 'o1', order_number: 'RBT-1', rabta_service_fee: 1.5, credit_applied: 0, payment_status: 'paid', status: 'cancelled', created_at: '2026-12-01T10:00:00Z' };
test('refund credit and cancellation charge are summed per order', () => {
  const wh = [{ id: 'w1', order_id: 'o1', transaction_type: 'cancellation_credit', direction: 'credit', amount: 1.2, created_at: '2026-12-02T10:00:00Z' }, { id: 'w2', order_id: 'other', transaction_type: 'cancellation_credit', amount: 9 }];
  const ch = [{ id: 'c1', order_id: 'o1', amount: 0.3, created_at: '2026-12-02T11:00:00Z' }];
  const m = orderMoney(order, wh, ch);
  assert.equal(m.refundCredit, 1.2); assert.equal(m.cancellationCharge, 0.3);
  assert.match(returnRefundNote(order, m), /Refund credit 1\.200 KWD.*Cancellation charge 0\.300 KWD/);
  assert.match(returnRefundNote({ ...order, status: 'returned' }, m), /Returned/);
  assert.equal(returnRefundNote({ ...order, status: 'delivered' }, m), null);
  const none = orderMoney(order, [], []);
  assert.match(returnRefundNote(order, none), /credited to your wallet after review/);
});
test('ledger is newest first, signs money in/out and filters by kind', () => {
  const wh = [{ id: 'w1', order_id: 'o1', transaction_type: 'cancellation_credit', direction: 'credit', amount: 1.2, created_at: '2026-12-02T10:00:00Z' }];
  const pays = [{ id: 'p1', amount: 2, status: 'pending_review', submitted_at: '2026-12-03T10:00:00Z' }];
  const items = buildLedger({ orders: [order], walletHistory: wh, payments: pays, charges: [], vendorRef: o => o.order_number });
  assert.deepEqual(items.map(i => i.kind), ['payment', 'credit', 'order']);
  assert.equal(items.find(i => i.kind === 'credit').signed, 1.2);
  assert.equal(items.find(i => i.kind === 'payment').signed, -2);
  assert.equal(filterLedger(items, 'payment').length, 1);
  assert.equal(filterLedger(items, 'all').length, 3);
  assert.deepEqual(visibleDetails({ id: 1, order_id: 2, amount: 3, note: '' }), [['amount', '3']]);
});
test('payment status wording never calls an unconfirmed transfer paid', () => {
  assert.equal(paymentStatusLabel('pending_review').tone, 'attention');
  assert.equal(paymentStatusLabel('confirmed').tone, 'success');
  assert.equal(paymentStatusLabel('expired').tone, 'danger');
});
test('verification and API lifecycle messages', () => {
  assert.equal(verificationInfo({ contact_verification_status: 'verified' }).tone, 'success');
  assert.equal(verificationInfo({ contact_verification_status: 'update_requested', contact_verification_note: ' fix ' }).note, 'fix');
  assert.equal(verificationInfo({}).status, 'pending');
  assert.equal(verificationInfo({ contact_verification_status: 'unreachable' }).needsAction, true);
  assert.equal(apiStatusInfo('active').canIssueKeys, true);
  assert.equal(apiStatusInfo('active', false).canIssueKeys, false);
  assert.equal(apiStatusInfo('revoked').canIssueKeys, false);
  assert.match(apiStatusInfo('revoked').message, /permanently/);
  assert.equal(apiStatusInfo(undefined).canRequestAgain, true);
  assert.equal(apiStatusInfo('revoked').canRequestAgain, false);
});

import { formatDateTime, formatDate } from '../../rabta-native/src/lib/format.ts';
test('dates are shown in Kuwait time, with Latin digits in Arabic', () => {
  assert.match(formatDateTime('2026-12-05T08:42:00Z', 'en'), /05 Dec 2026.*11:42/);
  assert.doesNotMatch(formatDateTime('2026-12-05T08:42:00Z', 'ar'), /[٠-٩]/);
  assert.match(formatDateTime('2026-12-05T08:42:00Z', 'ar'), /2026/);
  assert.equal(formatDateTime(null), '');
  assert.equal(formatDate('not a date'), '');
});

import { isExpoPushToken, buildMessage, planDispatch, chunk, classifyTicket, classifyReceipt, safeEqual, outcomeForOutbox } from '../../supabase/functions/rider-push-dispatch/lib.ts';
const row = (o = {}) => ({ outbox_id: 'ob1', order_id: 'or1', batch_id: null, order_count: 1, device_id: 'd1', user_id: 'u1', expo_push_token: 'ExponentPushToken[AAAAAAAAAAAAAAAAAAAAAA]', ...o });
test('push: token validation', () => {
  assert.equal(isExpoPushToken('ExponentPushToken[AAAAAAAAAAAAAAAAAAAAAA]'), true);
  assert.equal(isExpoPushToken('ExpoPushToken[abcdefghij_-1]'), true);
  assert.equal(isExpoPushToken('fcm:abc'), false); assert.equal(isExpoPushToken(null), false); assert.equal(isExpoPushToken('ExponentPushToken[x]'), false);
});
test('push: payload is high priority, audible, generic and bilingual, with no customer data', () => {
  const m = buildMessage(row({ order_count: 3 }));
  assert.equal(m.sound, 'default'); assert.equal(m.priority, 'high'); assert.equal(m.channelId, 'rider-deliveries');
  assert.match(m.title, /New delivery available/); assert.match(m.title, /توصيل/);
  assert.match(m.body, /3 new deliveries/);
  assert.deepEqual(Object.keys(m.data).sort(), ['batch_id', 'order_count', 'order_id', 'outbox_id', 'type']);
  assert.match(buildMessage(row()).body, /A new delivery is waiting/);
});
test('push: planning closes rows without devices and drops malformed tokens', () => {
  const p = planDispatch([row(), row({ device_id: 'd2', expo_push_token: 'bad' }), row({ outbox_id: 'ob2', device_id: null, user_id: null, expo_push_token: null })]);
  assert.deepEqual(p.outboxIds, ['ob1', 'ob2']); assert.equal(p.targets.length, 1); assert.deepEqual(p.badTokens, [{ outboxId: 'ob1', deviceId: 'd2' }]);
});
test('push: chunking, ticket and receipt classification', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(classifyTicket({ status: 'ok', id: 'T1' }), { kind: 'sent', ticketId: 'T1' });
  assert.equal(classifyTicket({ status: 'error', details: { error: 'DeviceNotRegistered' } }).kind, 'invalid_token');
  assert.equal(classifyTicket({ status: 'error', message: 'slow down', details: { error: 'MessageRateExceeded' } }).kind, 'error');
  assert.equal(classifyTicket(undefined).kind, 'error');
  assert.equal(classifyReceipt({ status: 'ok' }).ok, true);
  assert.equal(classifyReceipt({ status: 'error', details: { error: 'DeviceNotRegistered' } }).invalid, true);
  assert.equal(classifyReceipt(undefined).ok, false);
});
test('push: shared secret comparison and outbox outcomes', () => {
  assert.equal(safeEqual('abc', 'abc'), true); assert.equal(safeEqual('abc', 'abd'), false); assert.equal(safeEqual('abc', 'abcd'), false); assert.equal(safeEqual('', ''), true);
  assert.equal(outcomeForOutbox(0, 0, false).status, 'skipped');
  assert.equal(outcomeForOutbox(2, 1, true).status, 'done');
  assert.equal(outcomeForOutbox(0, 2, true).status, 'pending');
  assert.equal(outcomeForOutbox(0, 0, true).status, 'done');
});

import { parsePushData, routeForPush, createHandledTracker, platformFor } from '../../rabta-native/src/lib/pushRouting.ts';
const good = { type: 'new_delivery', outbox_id: 'ob1', order_id: 'or1', batch_id: null, order_count: 2 };
test('push routing: payload validation rejects anything unexpected', () => {
  assert.deepEqual(parsePushData(good), { type: 'new_delivery', outboxId: 'ob1', orderId: 'or1', batchId: null, orderCount: 2 });
  assert.equal(parsePushData(null), null); assert.equal(parsePushData('x'), null);
  assert.equal(parsePushData({ ...good, type: 'other' }), null);
  assert.equal(parsePushData({ ...good, order_id: '' }), null);
  assert.equal(parsePushData({ ...good, order_id: 'x'.repeat(65) }), null);
  assert.equal(parsePushData({ ...good, order_count: 'abc' }).orderCount, 1);
  assert.equal(parsePushData({ ...good, order_count: 99999 }).orderCount, 500);
});
test('push routing: tap opens Jobs, or stays on the active task', () => {
  assert.deepEqual(routeForPush(parsePushData(good), false), { tab: 'available', refresh: true });
  assert.deepEqual(routeForPush(parsePushData(good), true), { tab: 'active', refresh: true });
  assert.deepEqual(routeForPush(null, false), { tab: null, refresh: false });
});
test('push routing: a response is handled once; platform mapping', () => {
  const t = createHandledTracker(2);
  assert.equal(t.firstTime('a'), true); assert.equal(t.firstTime('a'), false);
  t.firstTime('b'); t.firstTime('c'); assert.equal(t.firstTime('a'), true);
  assert.equal(platformFor('android'), 'android'); assert.equal(platformFor('web'), null);
});
