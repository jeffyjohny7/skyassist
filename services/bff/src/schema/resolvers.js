import { GraphQLError } from 'graphql';
import { issueToken, requirePassenger, requireOps, checkOpsPassword, rateLimit } from '../auth.js';
import { authEvents } from '../metrics.js';

const enc = encodeURIComponent;
const PASSENGER_TTL = 30 * 60; // 30 minutes
const OPS_TTL = 8 * 60 * 60;   // one shift

/**
 * Golden rule for authorization: a passenger's identity comes ONLY from their verified token
 * (ctx.user.pnr), never from query arguments. So nobody can read another passenger's trip
 * by changing an id in a request.
 */
export function buildResolvers({ booking, baggage, cache, redis, logger, activeAlerts = async () => [] }) {
  const asPassenger = (ctx) => ({ pnr: requirePassenger(ctx), reqId: ctx.reqId });

  return {
    Query: {
      myTrip: async (_, __, ctx) => {
        const { pnr, reqId } = asPassenger(ctx);
        const b = await booking('GET', '/api/me/booking', { pnr, reqId, route: '/api/me/booking' });
        return { pnr, passenger: b.passenger, seatNo: b.seatNo, flight: b.flight };
      },

      alternatives: async (_, __, ctx) => {
        const { pnr, reqId } = asPassenger(ctx);
        const mine = await booking('GET', '/api/me/booking', { pnr, reqId, route: '/api/me/booking' });
        const no = mine.flight.flightNo;
        const r = await cache.getOrLoad(`alt:${no}`, () =>
          booking('GET', `/api/flights/${enc(no)}/alternatives`, { reqId, route: '/api/flights/:no/alternatives' }));
        return { items: r.value, cache: { source: r.source, latencyMs: r.latencyMs } };
      },

      seatMap: async (_, { flightNo }, ctx) => {
        const { reqId } = asPassenger(ctx);
        const r = await cache.getOrLoad(`seats:${flightNo.toUpperCase()}`, () =>
          booking('GET', `/api/flights/${enc(flightNo)}/seats`, { reqId, route: '/api/flights/:no/seats' }));
        return { flightNo, seats: r.value, cache: { source: r.source, latencyMs: r.latencyMs } };
      },

      myBags: (_, __, ctx) => {
        const { pnr, reqId } = asPassenger(ctx);
        return baggage('GET', '/api/me/bags', { pnr, reqId, route: '/api/me/bags' });
      },

      opsAlerts: (_, __, ctx) => {
        requireOps(ctx);
        return activeAlerts();
      },

      flights: async (_, __, ctx) => {
        requireOps(ctx);
        const r = await cache.getOrLoad('board', () => booking('GET', '/api/flights', { reqId: ctx.reqId, route: '/api/flights' }));
        return { items: r.value, cache: { source: r.source, latencyMs: r.latencyMs } };
      },

      notifications: (_, { limit }, ctx) => {
        const { pnr, reqId } = asPassenger(ctx);
        const n = Math.min(Math.max(limit ?? 20, 1), 50);
        return baggage('GET', `/api/me/notifications?limit=${n}`, { pnr, reqId, route: '/api/me/notifications' });
      },
    },

    // Field resolvers: each runs only if the screen asks for that field. Booking + vouchers come from
    // Postgres (booking-service), bags + notifications from MongoDB (baggage-service). One round trip for the app.
    Trip: {
      vouchers: (trip, _, ctx) => booking('GET', '/api/me/vouchers', { pnr: trip.pnr, reqId: ctx.reqId, route: '/api/me/vouchers' }),
      bags: (trip, _, ctx) => baggage('GET', '/api/me/bags', { pnr: trip.pnr, reqId: ctx.reqId, route: '/api/me/bags' }),
      unreadNotifications: async (trip, _, ctx) => {
        const list = await baggage('GET', '/api/me/notifications?limit=50', { pnr: trip.pnr, reqId: ctx.reqId, route: '/api/me/notifications' });
        return list.filter((n) => !n.readAt).length;
      },
    },
    Flight: { soldOut: (f) => f.seatsOpen === 0 },
    Notification: { read: (n) => Boolean(n.readAt) },

    Mutation: {
      signIn: async (_, { pnr, lastName }, ctx) => {
        const cleanPnr = String(pnr).trim().toUpperCase();
        await rateLimit(redis, `rl:signin:ip:${ctx.ip}`, { max: 20, windowSeconds: 900 }, logger);
        await rateLimit(redis, `rl:signin:pnr:${cleanPnr}`, { max: 5, windowSeconds: 900 }, logger);
        let p;
        try {
          p = await booking('POST', '/api/auth/verify', { body: { pnr: cleanPnr, lastName }, reqId: ctx.reqId, route: '/api/auth/verify' });
        } catch (err) {
          authEvents.inc({ role: 'PASSENGER', outcome: 'rejected' });
          if (['INVALID_CREDENTIALS', 'INVALID_INPUT'].includes(err.extensions?.code)) {
            throw new GraphQLError('Booking reference or last name is wrong', { extensions: { code: 'INVALID_CREDENTIALS' } });
          }
          throw err;
        }
        authEvents.inc({ role: 'PASSENGER', outcome: 'ok' });
        const { token, expiresAt } = await issueToken(
          { subject: p.passengerId, role: 'PASSENGER', pnr: p.pnr, name: p.firstName }, PASSENGER_TTL);
        return { token, expiresAt, role: 'PASSENGER', passenger: { firstName: p.firstName, lastName: p.lastName } };
      },

      holdSeat: async (_, { flightNo, seatNo }, ctx) => {
        const { pnr, reqId } = asPassenger(ctx);
        const hold = await booking('POST', '/api/me/holds', { body: { flightNo, seatNo }, pnr, reqId, route: '/api/me/holds' });
        await cache.invalidate('seat held');
        return hold;
      },

      confirmRebooking: async (_, { flightNo, seatNo }, ctx) => {
        const { pnr, reqId } = asPassenger(ctx);
        const b = await booking('POST', '/api/me/rebook', { body: { flightNo, seatNo }, pnr, reqId, route: '/api/me/rebook' });
        await cache.invalidate('rebooked');
        return { pnr, passenger: b.passenger, seatNo: b.seatNo, flight: b.flight };
      },

      markNotificationsRead: async (_, { ids }, ctx) => {
        const { pnr, reqId } = asPassenger(ctx);
        const r = await baggage('POST', '/api/me/notifications/read', { body: { ids }, pnr, reqId, route: '/api/me/notifications/read' });
        return r.marked;
      },

      opsSignIn: async (_, { password }, ctx) => {
        await rateLimit(redis, `rl:ops:ip:${ctx.ip}`, { max: 10, windowSeconds: 900 }, logger);
        if (!checkOpsPassword(password)) {
          authEvents.inc({ role: 'OPS', outcome: 'rejected' });
          throw new GraphQLError('Wrong staff password', { extensions: { code: 'INVALID_CREDENTIALS' } });
        }
        authEvents.inc({ role: 'OPS', outcome: 'ok' });
        const { token, expiresAt } = await issueToken({ subject: 'ops', role: 'OPS' }, OPS_TTL);
        return { token, expiresAt, role: 'OPS', passenger: null };
      },

      updateFlight: async (_, { flightNo, ...changes }, ctx) => {
        requireOps(ctx);
        const body = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== null && v !== undefined));
        const f = await booking('PATCH', `/api/flights/${enc(flightNo)}`, { body, reqId: ctx.reqId, route: '/api/flights/:no' });
        await cache.invalidate('flight updated');
        return f;
      },

      recordBagScan: async (_, { tag, stage, airport, location }, ctx) => {
        requireOps(ctx);
        const r = await baggage('POST', '/api/scans', { body: { tag, stage, airport, location: location ?? '' }, reqId: ctx.reqId, route: '/api/scans' });
        const bags = await baggage('GET', '/api/me/bags', { pnr: r.scan.pnr, reqId: ctx.reqId, route: '/api/me/bags' });
        return bags.find((b) => b.tag === r.scan.tag) ?? null;
      },

      redeemVoucher: (_, { code }, ctx) => {
        requireOps(ctx);
        return booking('POST', '/api/vouchers/redeem', { body: { code }, reqId: ctx.reqId, route: '/api/vouchers/redeem' });
      },
    },
  };
}
