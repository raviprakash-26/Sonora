import test from 'node:test';
import assert from 'node:assert/strict';
import { headroom } from '../src/core/equalizer.js';

test('flat equaliser keeps unity gain', () => {
  assert.equal(headroom([0, 0, 0, 0, 0]), 1);
});

test('negative EQ bands do not reduce headroom', () => {
  assert.equal(headroom([-12, -6, 0, -3, -1]), 1);
});

test('headroom compensates for the combined positive boosts', () => {
  const expected = 10 ** (-11 / 20);
  assert.ok(Math.abs(headroom([7, 4, 0, 0, 0]) - expected) < 1e-12);
});

test('headroom remains safe when several bands are boosted', () => {
  const actualDb = 20 * Math.log10(headroom([12, 12, 12, 12, 12]));
  assert.ok(Math.abs(actualDb + 60) < 1e-10);
});

test('invalid EQ values are safely ignored', () => {
  assert.equal(headroom([NaN, Infinity, 'bad', null, undefined]), 1);
});
