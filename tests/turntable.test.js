import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_NEEDLE_ANGLE, PARKED_NEEDLE_ANGLE, stylusOnRecord } from '../src/core/turntable.js';

test('parked tonearm sits outside the vinyl and pauses playback', () => {
  assert.equal(stylusOnRecord(PARKED_NEEDLE_ANGLE), false);
});

test('lowered tonearm lands in the outer playing groove', () => {
  assert.equal(stylusOnRecord(ACTIVE_NEEDLE_ANGLE), true);
});

test('moving the stylus inward keeps it on the record', () => {
  assert.equal(stylusOnRecord(120), true);
  assert.equal(stylusOnRecord(128), true);
});

test('lifting the stylus beyond the centre label pauses playback', () => {
  assert.equal(stylusOnRecord(130), false);
  assert.equal(stylusOnRecord(131), false);
});

test('out-of-range angles are clamped safely', () => {
  assert.equal(stylusOnRecord(-500), false);
  assert.equal(stylusOnRecord(500), false);
});
