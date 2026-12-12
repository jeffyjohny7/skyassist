import { Kafka, logLevel } from 'kafkajs';
import { topicsFor, parseEnvelope, toLiveActions } from './events.js';
import { cdcEvents, cdcEventAge } from '../metrics.js';

/**
 * Reads the Debezium topics and turns each committed database change into:
 *   - a live push to the right phones (via the hub)
 *   - a room move after a rebooking
 *   - cache invalidation (so Redis never serves a stale gate or seat count,
 *     even when the change came through a back door like psql or another service)
 *
 * Consumer group per BFF instance ("bff-live-<host>"): EVERY instance must see EVERY event,
 * because a passenger's phone may be connected to any of them. Step 5's agents do the opposite:
 * they share ONE group, so each event is handled exactly once.
 *
 * Kafka down? The BFF keeps serving GraphQL and retries in the background.
 */
export function startCdcConsumer({
  brokers, topicPrefix, groupId, hub, cache, logger,
  maxEventAgeMs = 60_000, retryMs = 10_000, seatBatchMs = 300, invalidateDebounceMs = 200,
  createKafka = (cfg) => new Kafka(cfg),
}) {
  const topics = topicsFor(topicPrefix);
  const tableOf = new Map(Object.entries(topics).map(([name, t]) => [t, name]));
  const state = { status: 'connecting', lastEventAt: null };
  let consumer = null;
  let stopped = false;
  let retryTimer = null;

  // Re-seeding or a busy minute can change hundreds of seats: send them to apps in small batches.
  const seatBatch = new Map(); // flightId -> Map(seatNo -> status)
  let seatTimer = null;
  function queueSeat({ flightId, seatNo, status }) {
    if (!seatBatch.has(flightId)) seatBatch.set(flightId, new Map());
    seatBatch.get(flightId).set(seatNo, status);
    seatTimer ??= setTimeout(flushSeats, seatBatchMs);
  }
  function flushSeats() {
    seatTimer = null;
    for (const [flightId, seats] of seatBatch) {
      hub.publish('all', 'seats.changed', { flightId, seats: [...seats].map(([seatNo, status]) => ({ seatNo, status })) });
    }
    seatBatch.clear();
  }

  // 300 seat changes -> one cache invalidation, not 300.
  let invalidateTimer = null;
  function invalidateSoon() {
    invalidateTimer ??= setTimeout(() => { invalidateTimer = null; cache.invalidate('cdc'); }, invalidateDebounceMs);
  }

  async function handle({ topic, message }) {
    let env;
    try {
      env = parseEnvelope(message.value);
    } catch (err) {
      logger.warn({ topic, offset: message.offset, err: err.message }, 'skipping unreadable change event');
      return; // one bad message must not stop the stream
    }
    if (!env) return;
    cdcEvents.inc({ table: tableOf.get(topic) ?? topic, op: env.op });
    state.lastEventAt = new Date().toISOString();
    const ageMs = env.committedAt ? Date.now() - env.committedAt : 0;
    if (env.op !== 'r' && env.committedAt) cdcEventAge.observe(ageMs / 1000);

    const actions = toLiveActions(topic, env, topics);
    if (actions.invalidateCache) invalidateSoon();
    if (actions.move) hub.moveToFlight(actions.move.passengerId, actions.move.flightId);
    // Old news (e.g. replayed after a restart): the cache and rooms are fixed above, but phones aren't alerted.
    if (ageMs > maxEventAgeMs) return;
    if (actions.seat) queueSeat(actions.seat);
    for (const p of actions.pushes) hub.publish(p.room, p.type, p.data);
  }

  // kafkajs is chatty while Kafka is down; its lines go to debug, ours say what matters.
  const logCreator = () => ({ namespace, log }) => logger.debug({ kafkajs: namespace }, log.message);

  async function start() {
    if (stopped) return;
    try {
      const kafka = createKafka({ clientId: groupId, brokers, logLevel: logLevel.WARN, logCreator, retry: { retries: 5 } });
      consumer = kafka.consumer({ groupId, allowAutoTopicCreation: true });
      // Status follows the real connection: Kafka lost -> "retrying", back in the group -> "connected".
      consumer.on(consumer.events.GROUP_JOIN, () => { state.status = 'connected'; });
      consumer.on(consumer.events.CRASH, ({ payload }) => {
        state.status = 'retrying';
        if (payload?.restart) return; // kafkajs restarts itself for retriable errors
        logger.warn({ err: payload?.error?.message }, 'live updates: consumer stopped, restarting');
        consumer.disconnect().catch(() => {}).finally(schedule);
      });
      await consumer.connect();
      await consumer.subscribe({ topics: Object.values(topics), fromBeginning: false });
      await consumer.run({ eachMessage: handle });
      state.status = 'connected';
      logger.info({ groupId }, 'live updates: reading CDC topics from Kafka');
    } catch (err) {
      state.status = 'retrying';
      logger.warn({ err: err.message }, `live updates unavailable (Kafka not reachable yet), retrying in ${retryMs / 1000} s`);
      await consumer?.disconnect().catch(() => {});
      schedule();
    }
  }
  function schedule() {
    if (!stopped) retryTimer = setTimeout(start, retryMs);
  }

  start();

  return {
    state,
    async stop() {
      stopped = true;
      clearTimeout(retryTimer);
      clearTimeout(seatTimer);
      clearTimeout(invalidateTimer);
      await consumer?.disconnect().catch(() => {});
    },
  };
}
