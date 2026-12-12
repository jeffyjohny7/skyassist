import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestAlternatives, careFor, delayOf, scanMessage } from '../src/policy.js';

const P = { mealAfterMinutes: 120, hotelAfterMinutes: 240, mealAmount: 800, hotelAmount: 4500 };
const at = (min) => new Date(Date.UTC(2026, 11, 12, 13, 30) + min * 60_000).toISOString();
const flight = (delay, status = delay ? 'DELAYED' : 'ON_TIME') => ({ flight_no: 'SA 101', status, scheduled_dep: at(0), estimated_dep: at(delay) });

test('crossing 2 h -> meal voucher only', () => {
  const care = careFor(flight(90), flight(150), P);
  assert.equal(care.level, 1);
  assert.deepEqual(care.vouchers.map((v) => v.type), ['MEAL']);
  assert.equal(care.delayMinutes, 150);
});

test('moving within the same level does nothing (no re-trigger at 150 -> 160)', () => {
  assert.equal(careFor(flight(150), flight(160), P), null);
});

test('crossing 4 h -> meal + hotel', () => {
  assert.deepEqual(careFor(flight(150), flight(250), P).vouchers.map((v) => v.type), ['MEAL', 'HOTEL']);
});

test('cancellation -> meal + hotel, even from on time', () => {
  const care = careFor(flight(0), flight(0, 'CANCELLED'), P);
  assert.equal(care.cancelled, true);
  assert.equal(care.vouchers.length, 2);
});

test('a flight inserted already delayed 2 h+ triggers care; delays getting shorter never do', () => {
  assert.equal(careFor(null, flight(130), P).level, 1);
  assert.equal(careFor(flight(150), flight(30), P), null);
  assert.equal(delayOf(flight(45)), 45);
});

test('alternatives: only flights with open seats, at most 3', () => {
  const alts = [{ flightNo: 'A', seatsOpen: 0 }, { flightNo: 'B', seatsOpen: 2 }, { flightNo: 'C', seatsOpen: 9 }, { flightNo: 'D', seatsOpen: 1 }, { flightNo: 'E', seatsOpen: 4 }];
  assert.deepEqual(bestAlternatives(alts).map((a) => a.flightNo), ['B', 'C', 'D']);
});

test('scan messages read naturally', () => {
  assert.deepEqual(scanMessage({ stage: 'LOADED', tag: 'SA101-0001', flightNo: 'SA 101', airport: 'COK' }), ['Bag on board', 'Bag SA101-0001 is loaded on SA 101.']);
});
