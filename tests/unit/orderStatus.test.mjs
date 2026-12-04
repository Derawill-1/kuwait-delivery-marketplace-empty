import test from 'node:test';
import assert from 'node:assert/strict';
import { normStatus, bulkAggregate, canPayOrder, canCancelOrder, orderMatches } from '../../src/orderStatus.ts';

test('cancelled and canceled are normalised to one spelling', () => {
  assert.equal(normStatus('canceled'), 'cancelled');
  assert.equal(normStatus(' CANCELLED '), 'cancelled');
});

test('cancelled orders can neither be paid nor cancelled again', () => {
  const o = { status: 'canceled', payment_status: 'unpaid', rabta_service_fee: 1.2 };
  assert.equal(canPayOrder(o), false);
  assert.equal(canCancelOrder(o), false);
});

test('Pay now only for unpaid orders with a price; never while awaiting verification or once paid', () => {
  const base = { status: 'pending', rabta_service_fee: 1.2 };
  assert.equal(canPayOrder({ ...base, payment_status: 'unpaid' }), true);
  assert.equal(canPayOrder({ ...base, payment_status: 'awaiting_verification' }), false);
  assert.equal(canPayOrder({ ...base, payment_status: 'paid' }), false);
  assert.equal(canPayOrder({ ...base, payment_status: 'unpaid', rabta_service_fee: null }), false);
});

test('Cancel is only offered before pickup', () => {
  for (const s of ['pending', 'confirmed', 'assigned']) assert.equal(canCancelOrder({ status: s }), true);
  for (const s of ['picked_up', 'in_transit', 'delivered', 'cancelled', 'returned']) assert.equal(canCancelOrder({ status: s }), false);
});

test('bulk aggregate status', () => {
  const b = (...s) => bulkAggregate(s.map((status) => ({ status })));
  assert.equal(b('pending', 'pending'), 'pending');
  assert.equal(b('assigned', 'pending'), 'in_progress');
  assert.equal(b('delivered', 'pending'), 'partially_delivered');
  assert.equal(b('delivered', 'delivered'), 'delivered');
  assert.equal(b('cancelled', 'canceled'), 'cancelled');
  assert.equal(b('delivered', 'cancelled'), 'partially_cancelled');
  assert.equal(b('pending', 'cancelled'), 'partially_cancelled');
});

test('search matches partial RABTA and vendor references', () => {
  const o = { order_number: 'RBT-00045', vendor_order_number: 'PP-00012', customer_name: 'Sara', customer_mobile: '+96550001111' };
  assert.ok(orderMatches(o, '0045'));
  assert.ok(orderMatches(o, 'pp-000'));
  assert.ok(orderMatches(o, 'sara'));
  assert.ok(orderMatches(o, '5000'));
  assert.ok(!orderMatches(o, 'RBT-99999'));
});

import { riderPayOf } from '../../src/riderJobHelpers.ts';

test('rider earning uses rider_pay only and never the vendor charge', () => {
  assert.equal(riderPayOf({ task_type: 'single', rider_pay: 1.1, vendor_service_fee: 1.9 }, []), 1.1);
  assert.equal(riderPayOf({ task_type: 'single', rider_pay: null, vendor_service_fee: 1.9 }, []), 0);
  assert.equal(riderPayOf({ task_type: 'single', vendor_service_fee: 1.9 }, []), 0);
});

test('bulk earning is the sum of every stop and is pending if any stop is unpriced', () => {
  const batch = { task_type: 'batch' };
  assert.equal(riderPayOf(batch, [{ rider_pay: 1.1 }, { rider_pay: 0.55 }]), 1.65);
  assert.equal(riderPayOf(batch, [{ rider_pay: 1.1 }, { rider_pay: null }]), 0);
  assert.equal(riderPayOf(batch, []), 0);
});
