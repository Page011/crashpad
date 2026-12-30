import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../ui/math.js';

test('palette leaves plain numbers alone and accepts explicit calculations', () => {
  assert.equal(calculate('0042'), null);
  assert.equal(calculate('= 0042'), 42);
  assert.equal(calculate('0042', true), 42);
  assert.equal(calculate('timer 20m tea'), null);
});

test('keyboard and keypad share precedence, powers and decimal rounding', () => {
  for (const [expr, expected] of [
    ['2+3*4', 14], ['(48 + 12) × 3', 180], ['12 ÷ 4 − 1', 2],
    ['-2^2', -4], ['2^3^2', 512], ['2^-2', 0.25], ['8%3', 2],
    ['.1 + .2', 0.3], ['1e-7 * 1e7', 1], ['123456789012345+1', 123456789012346],
  ]) assert.equal(calculate(expr), expected, expr);
});

test('invalid or non-finite intermediate results cannot be copied', () => {
  for (const expr of ['', '()', '3 +', '(2+3', '1/0', '1/(1/0)', '1%0', '1.2.3', '1e999', 'alert(1)', '2+'.repeat(300) + '2']) {
    assert.equal(calculate(expr, true), null, expr);
  }
});
