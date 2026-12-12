import { actions } from '../metrics.js';

/**
 * Rebooking follow-up. Trigger: a NEW active booking that replaced an old one (rebooked_from is set).
 * Moves the passenger's checked bags to the new flight and tells them. The bookings table has no PNR,
 * so the agent resolves the booking id through the booking service.
 */
export function createRebookingAgent({ booking, baggage, logger }) {
  return async function onBookingChange(env) {
    const row = env.after;
    if (env.op !== 'c' || row?.status !== 'ACTIVE' || !row.rebooked_from) return { skipped: 'not a rebooking' };
    const b = await booking('GET', `/api/bookings/${row.id}`);
    const { moved } = await baggage('POST', '/api/bags/retag', { body: { pnr: b.pnr, flightNo: b.flightNo } });
    actions.inc({ agent: 'rebooking', action: 'retag_bags', result: moved ? 'moved' : 'no_bags' });
    await baggage('POST', '/api/notifications', {
      body: {
        pnr: b.pnr, kind: 'REBOOKING', title: `You're on ${b.flightNo}`,
        body: `Seat ${b.seatNo} is yours. ${moved ? `Your ${moved} checked bag${moved > 1 ? 's have' : ' has'} been moved to ${b.flightNo}.` : 'You have no checked bags to move.'}`,
        dedupeKey: `rebook:${b.id}`,
      },
    });
    logger.info({ bookingId: b.id, flightNo: b.flightNo, bagsMoved: moved }, 'rebooking follow-up done');
    return { bookingId: b.id, bagsMoved: moved };
  };
}
