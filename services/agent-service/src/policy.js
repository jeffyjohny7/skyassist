/**
 * The airline's care policy as plain, tested functions. Money is decided by RULES, never by an LLM.
 *   delay >= 2 h            -> meal voucher
 *   delay >= 4 h, cancelled -> meal + hotel
 * Care is triggered when a flight CROSSES a level (e.g. 90 -> 150 min), so a flight that
 * bounces between 150 and 160 min doesn't re-trigger. Vouchers are idempotent anyway.
 */
export const delayOf = (f) => (f ? Math.max(0, Math.round((Date.parse(f.estimated_dep) - Date.parse(f.scheduled_dep)) / 60_000)) : 0);

export function careLevel(f, policy) {
  if (!f) return 0;
  if (f.status === 'CANCELLED' || delayOf(f) >= policy.hotelAfterMinutes) return 2;
  if (delayOf(f) >= policy.mealAfterMinutes) return 1;
  return 0;
}

/** What care does this flight change trigger? null = nothing to do. */
export function careFor(before, after, policy) {
  const was = careLevel(before, policy);
  const now = careLevel(after, policy);
  if (now <= was) return null;
  const vouchers = [{ type: 'MEAL', amount: policy.mealAmount, validHours: 6 }];
  if (now >= 2) vouchers.push({ type: 'HOTEL', amount: policy.hotelAmount, validHours: 24 });
  return {
    level: now,
    cancelled: after.status === 'CANCELLED',
    delayMinutes: delayOf(after),
    vouchers,
    reason: after.status === 'CANCELLED' ? 'Flight cancelled' : `Delay of ${delayOf(after)} minutes`,
  };
}

/** Pick the best alternatives a passenger can actually take: has seats, ordered by departure. */
export function bestAlternatives(alternatives, limit = 3) {
  return alternatives.filter((a) => a.seatsOpen > 0).slice(0, limit);
}

const STAGE_TEXT = {
  CHECK_IN: (s) => ['Bag checked in', `Bag ${s.tag} is checked in at ${s.airport}.`],
  SECURITY: (s) => ['Bag screened', `Bag ${s.tag} passed security screening.`],
  LOADED: (s) => ['Bag on board', `Bag ${s.tag} is loaded on ${s.flightNo}.`],
  ARRIVED: (s) => ['Bag on the belt', `Bag ${s.tag} has arrived at ${s.airport}. Head to the belt.`],
};
export const scanMessage = (scan) => (STAGE_TEXT[scan.stage] ?? STAGE_TEXT.CHECK_IN)(scan);
