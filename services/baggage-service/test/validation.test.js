import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanSchema, notificationSchema } from '../src/validation.js';

test('scans are normalised and checked', () => {
  const s = scanSchema.parse({ tag: 'sa101-0001', stage: 'LOADED', airport: 'cok' });
  assert.equal(s.tag, 'SA101-0001');
  assert.equal(s.airport, 'COK');
  assert.equal(scanSchema.safeParse({ tag: 'SA101-0001', stage: 'LOST', airport: 'COK' }).success, false);
});

test('notifications need a valid PNR and kind', () => {
  assert.equal(notificationSchema.safeParse({ pnr: 'K7Q2ZP', kind: 'DELAY', title: 't', body: 'b' }).success, true);
  assert.equal(notificationSchema.safeParse({ pnr: 'bad', kind: 'DELAY', title: 't', body: 'b' }).success, false);
});
