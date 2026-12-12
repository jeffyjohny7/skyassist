import { bestAlternatives, careFor } from '../policy.js';
import { clock } from '../writer.js';
import { actions, messageSource } from '../metrics.js';

/** Run fn over items with at most `limit` in flight (a full A320 is ~180 passengers). */
async function mapLimit(items, limit, fn) {
  const out = [];
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    // eslint-disable-next-line security/detect-object-injection -- k is a numeric array index we control
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  });
  await Promise.all(workers);
  return out;
}

/**
 * Disruption agent. Trigger: a flight row changes and CROSSES a care level (>= 2 h, >= 4 h, cancelled).
 * For EVERY passenger on that flight: issue vouchers (rules), find the best open alternatives,
 * write a calm message (LLM optional) and send it. Every step is idempotent, so a redelivered
 * event can't double-issue a voucher or double-notify.
 */
export function createDisruptionAgent({ booking, baggage, policy, write, logger }) {
  return async function onFlightChange(env) {
    const care = careFor(env.before, env.after, policy);
    if (!care) return { skipped: 'no new care level' };
    const flightNo = env.after.flight_no;
    const path = `/api/flights/${encodeURIComponent(flightNo)}`;
    const [passengers, alternatives] = await Promise.all([booking('GET', `${path}/passengers`), booking('GET', `${path}/alternatives`)]);
    const options = bestAlternatives(alternatives).map((a) => ({ flightNo: a.flightNo, departs: clock(a.estimatedDep), seatsOpen: a.seatsOpen }));

    await mapLimit(passengers, 5, async (p) => {
      for (const v of care.vouchers) {
        const r = await booking('POST', '/api/vouchers/issue', {
          body: { pnr: p.pnr, type: v.type, amount: v.amount, reason: care.reason, validHours: v.validHours },
        });
        actions.inc({ agent: 'disruption', action: `voucher_${v.type.toLowerCase()}`, result: r.created ? 'issued' : 'already_issued' });
      }
      // Only what the message needs, nothing that identifies the passenger beyond a first name.
      const facts = {
        firstName: p.firstName, flightNo, cancelled: care.cancelled, delayMinutes: care.delayMinutes,
        newDeparture: clock(env.after.estimated_dep), vouchers: care.vouchers.map(({ type, amount }) => ({ type, amount })), alternatives: options,
      };
      const msg = await write(facts);
      messageSource.inc({ source: msg.source });
      await baggage('POST', '/api/notifications', {
        body: { pnr: p.pnr, kind: 'VOUCHER', title: msg.title, body: msg.body, dedupeKey: `care:${flightNo}:${care.level}:${p.pnr}` },
      });
      actions.inc({ agent: 'disruption', action: 'notify', result: msg.source });
    });

    logger.info({ flightNo, level: care.level, passengers: passengers.length, alternatives: options.length }, 'disruption care delivered');
    return { flightNo, level: care.level, passengers: passengers.length };
  };
}
