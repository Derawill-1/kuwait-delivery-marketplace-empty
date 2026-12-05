import test from 'node:test';
import assert from 'node:assert/strict';
import { contactActions, checkNote } from '../../src/contactVerification.ts';

test('Verify and Request Update are unavailable until both checks are recorded', () => {
  let a = contactActions('unchecked', 'unchecked', false, 'reason');
  assert.equal(a.canVerify, false); assert.equal(a.canRequestUpdate, false);
  a = contactActions('passed', 'unchecked', false, 'reason');
  assert.equal(a.canVerify, false); assert.equal(a.canRequestUpdate, false);
});
test('a failed check can never verify but can request an update with a reason', () => {
  const a = contactActions('passed', 'failed', false, 'Phone does not answer');
  assert.equal(a.canVerify, false); assert.equal(a.canRequestUpdate, true);
  assert.equal(contactActions('passed', 'failed', false, '  ').canRequestUpdate, false);
});
test('both passed enables Verify; after verification Verify disappears and Request Update stays', () => {
  assert.equal(contactActions('passed', 'passed', false, '').canVerify, true);
  const v = contactActions('passed', 'passed', true, 'Number changed');
  assert.equal(v.showVerify, false); assert.equal(v.canVerify, false); assert.equal(v.canRequestUpdate, true);
});
test('failed checks are written into the note', () => {
  assert.equal(checkNote('failed', 'passed', 'No reply'), 'WhatsApp check failed. No reply');
  assert.equal(checkNote('failed', 'failed', ''), 'WhatsApp and local call check failed.');
  assert.equal(checkNote('passed', 'passed', 'ok'), 'ok');
});

import { apiActionsFor, canTransition } from '../../src/vendorApiStatus.ts';

test('Vendor API actions per status', () => {
  assert.deepEqual(apiActionsFor('pending'), ['approve', 'revoke']);
  assert.deepEqual(apiActionsFor('active'), ['suspend', 'revoke']);
  assert.deepEqual(apiActionsFor('suspended'), ['reactivate', 'revoke']);
  assert.deepEqual(apiActionsFor('revoked'), []);
});
test('a revoked integration can never be approved or restored', () => {
  for (const to of ['active', 'pending', 'suspended']) assert.equal(canTransition('revoked', to), false);
  assert.equal(canTransition('active', 'active'), false);
  assert.equal(canTransition('suspended', 'active'), true);
});

import { validateCaseUpdate, canCreateReplacement, money } from '../../src/cancelledOrders.ts';

test('resolving a cancelled-order case needs an explanatory note', () => {
  assert.ok(validateCaseUpdate('resolved', '   '));
  assert.ok(validateCaseUpdate('resolved', 'ok'));
  assert.equal(validateCaseUpdate('resolved', 'Refund checked with the vendor'), null);
  assert.equal(validateCaseUpdate('reviewing', ''), null);
  assert.ok(validateCaseUpdate('closed', 'note here'));
});
test('a replacement is offered once, to staff who can manage cases', () => {
  assert.equal(canCreateReplacement({ order_id: 'a', case_status: 'open' }, true), true);
  assert.equal(canCreateReplacement({ order_id: 'a', case_status: 'open' }, false), false);
  assert.equal(canCreateReplacement({ order_id: 'a', case_status: 'resolved', replacement_order_id: 'b' }, true), false);
});
test('missing money is shown as a dash, never as zero', () => {
  assert.equal(money(null), '—'); assert.equal(money(''), '—'); assert.equal(money('1.55'), '1.550'); assert.equal(money(0), '0.000');
});
