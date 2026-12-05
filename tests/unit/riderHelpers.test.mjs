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
