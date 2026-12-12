import { Kafka, logLevel } from 'kafkajs';
import { parseEnvelope, topicsFor } from './events.js';
import { eventsHandled, handleSeconds } from './metrics.js';

/**
 * The agents' Kafka consumer.
 *  - ONE shared consumer group: each event goes to exactly one running agent instance.
 *  - Delivery is "at least once" (a crash before the offset commit means the event comes again),
 *    and every agent action is idempotent, so the result is "effectively once".
 *  - Unlike the BFF's live push, agents never skip old events: if they were down for 10 minutes,
 *    the passengers on a delayed flight still get their vouchers when they come back.
 *  - A failing event is retried with backoff; if it still fails (or can't be parsed) it goes to the
 *    dead-letter topic `<prefix>.agents.dlq` with the error, and the stream moves on.
 */
export function startAgents({
  brokers, groupId, topicPrefix, handlers, logger,
  attempts = 3, backoffMs = 500, retryMs = 10_000, createKafka = (cfg) => new Kafka(cfg),
}) {
  const topics = topicsFor(topicPrefix);
  const route = new Map([
    [topics.flights, ['disruption', handlers.onFlightChange]],
    [topics.bookings, ['rebooking', handlers.onBookingChange]],
    [topics.bagScans, ['bags', handlers.onBagScan]],
  ]);
  const dlqTopic = `${topicPrefix}.agents.dlq`;
  const state = { status: 'connecting', lastEventAt: null, deadLettered: 0 };
  let consumer = null;
  let producer = null;
  let stopped = false;
  let retryTimer = null;

  async function deadLetter(topic, message, err) {
    state.deadLettered += 1;
    eventsHandled.inc({ topic, result: 'dead_letter' });
    logger.error({ topic, offset: message.offset, err: err.message }, 'event sent to dead-letter topic');
    await producer.send({
      topic: dlqTopic,
      messages: [{ key: message.key, value: message.value, headers: { 'x-source-topic': topic, 'x-error': String(err.message).slice(0, 500) } }],
    }).catch((e) => logger.error({ err: e.message }, 'could not write to dead-letter topic'));
  }

  async function handle({ topic, message }) {
    let env;
    try {
      env = parseEnvelope(message.value);
    } catch (err) {
      await deadLetter(topic, message, err); // poison message: retrying can't fix bad JSON
      return;
    }
    if (!env || env.op === 'r') return; // tombstones and snapshot rows
    const [agent, fn] = route.get(topic) ?? [];
    if (!fn) return;
    state.lastEventAt = new Date().toISOString();
    const timer = handleSeconds.startTimer({ agent });
    for (let attempt = 1; ; attempt += 1) {
      try {
        const result = await fn(env);
        eventsHandled.inc({ topic, result: result?.skipped ? 'skipped' : 'acted' });
        timer();
        return;
      } catch (err) {
        if (err.retriable === false || attempt >= attempts) {
          await deadLetter(topic, message, err);
          return;
        }
        logger.warn({ agent, attempt, err: err.message }, 'agent step failed, retrying');
        await new Promise((r) => setTimeout(r, backoffMs * 2 ** (attempt - 1)));
      }
    }
  }

  const logCreator = () => ({ namespace, log }) => logger.debug({ kafkajs: namespace }, log.message);

  async function start() {
    if (stopped) return;
    try {
      const kafka = createKafka({ clientId: 'skyassist-agents', brokers, logLevel: logLevel.WARN, logCreator, retry: { retries: 5 } });
      producer = kafka.producer({ allowAutoTopicCreation: true });
      consumer = kafka.consumer({ groupId, allowAutoTopicCreation: true });
      consumer.on(consumer.events.GROUP_JOIN, () => { state.status = 'connected'; });
      consumer.on(consumer.events.CRASH, ({ payload }) => {
        state.status = 'retrying';
        if (payload?.restart) return;
        consumer.disconnect().catch(() => {}).finally(schedule);
      });
      await producer.connect();
      await consumer.connect();
      await consumer.subscribe({ topics: [...route.keys()], fromBeginning: false });
      await consumer.run({ partitionsConsumedConcurrently: 3, eachMessage: handle });
      state.status = 'connected';
      logger.info({ groupId, topics: [...route.keys()] }, 'agents listening for CDC events');
    } catch (err) {
      state.status = 'retrying';
      logger.warn({ err: err.message }, `agents can't reach Kafka yet, retrying in ${retryMs / 1000} s`);
      await consumer?.disconnect().catch(() => {});
      await producer?.disconnect().catch(() => {});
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
      await consumer?.disconnect().catch(() => {});
      await producer?.disconnect().catch(() => {});
    },
  };
}
