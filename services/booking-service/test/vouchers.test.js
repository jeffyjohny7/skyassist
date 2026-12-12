import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voucherCode, parseVoucherCode } from '../src/vouchers.js';

test('a genuine voucher code round-trips to its id', () => {
  assert.equal(parseVoucherCode(voucherCode(42)), 42);
});

test('a forged or altered code is rejected', () => {
  const code = voucherCode(42);
  assert.equal(parseVoucherCode(code.replace('V-42-', 'V-43-')), null); // someone else's id
  assert.equal(parseVoucherCode('V-42-0000000000000000'), null);       // made-up signature
  assert.equal(parseVoucherCode('hello'), null);
});
