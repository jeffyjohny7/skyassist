import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flightParam, seatChoiceSchema, verifySchema } from '../src/validation.js';

test('flight numbers are normalised to "SA 101"', () => {
  assert.equal(flightParam.parse({ flightNo: 'sa101' }).flightNo, 'SA 101');
  assert.equal(flightParam.parse({ flightNo: 'SA 101' }).flightNo, 'SA 101');
});

test('bad input is rejected before touching the database', () => {
  assert.equal(seatChoiceSchema.safeParse({ flightNo: 'SA 103', seatNo: '99Z' }).success, false);
  assert.equal(verifySchema.safeParse({ pnr: 'abc', lastName: 'Menon' }).success, false);
  assert.equal(verifySchema.parse({ pnr: 'k7q2zp', lastName: 'Menon' }).pnr, 'K7Q2ZP');
});
