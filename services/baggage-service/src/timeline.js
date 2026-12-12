import { STAGES } from './db.js';

const LABELS = { CHECK_IN: 'Checked in', SECURITY: 'Security screened', LOADED: 'Loaded on aircraft', ARRIVED: 'Arrived at belt' };

/**
 * Turn a bag and its raw scan events into the timeline the app draws:
 * done -> current -> pending. Pure function: easy to test, no database involved.
 */
export function buildTimeline(bag, scans) {
  const latestByStage = new Map();
  for (const s of scans) {
    const prev = latestByStage.get(s.stage);
    if (!prev || new Date(s.scannedAt) > new Date(prev.scannedAt)) latestByStage.set(s.stage, s);
  }
  const reached = STAGES.filter((st) => latestByStage.has(st));
  const currentStage = reached.length ? reached[reached.length - 1] : null;

  const steps = STAGES.map((stage) => {
    const scan = latestByStage.get(stage);
    let status = 'pending';
    if (scan) status = stage === currentStage ? 'current' : 'done';
    return {
      stage,
      label: LABELS[stage],
      status,
      airport: scan?.airport ?? null,
      location: scan?.location ?? null,
      scannedAt: scan?.scannedAt ?? null,
    };
  });

  const last = currentStage ? latestByStage.get(currentStage) : null;
  return {
    tag: bag.tag,
    flightNo: bag.flightNo,
    weightKg: bag.weightKg ?? null,
    currentStage,
    lastScan: last ? { stage: last.stage, airport: last.airport, location: last.location, scannedAt: last.scannedAt } : null,
    steps,
  };
}
