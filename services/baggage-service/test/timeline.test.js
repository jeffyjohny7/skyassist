import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline } from '../src/timeline.js';

const bag = { tag: 'SA101-0001', flightNo: 'SA 101', weightKg: 23 };
const at = (m) => new Date(Date.UTC(2026, 11, 12, 10, m));

test('no scans: every stage pending', () => {
  const t = buildTimeline(bag, []);
  assert.equal(t.currentStage, null);
  assert.deepEqual(t.steps.map((s) => s.status), ['pending', 'pending', 'pending', 'pending']);
});

test('scans become done -> current -> pending, in stage order', () => {
  const t = buildTimeline(bag, [
    { stage: 'SECURITY', airport: 'COK', location: 'B', scannedAt: at(20) },
    { stage: 'CHECK_IN', airport: 'COK', location: 'Counter 12', scannedAt: at(5) },
  ]);
  assert.equal(t.currentStage, 'SECURITY');
  assert.deepEqual(t.steps.map((s) => s.status), ['done', 'current', 'pending', 'pending']);
  assert.equal(t.lastScan.location, 'B');
});

test('a re-scan at the same stage keeps the latest time', () => {
  const t = buildTimeline(bag, [
    { stage: 'CHECK_IN', airport: 'COK', location: 'Counter 12', scannedAt: at(5) },
    { stage: 'CHECK_IN', airport: 'COK', location: 'Counter 13', scannedAt: at(9) },
  ]);
  assert.equal(t.steps[0].location, 'Counter 13');
});
