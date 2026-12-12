import express from 'express';
import { config } from './config.js';
import { logger } from './logger.js';
import { register } from './metrics.js';
import { booking, baggage } from './clients.js';
import { writeMessage } from './writer.js';
import { startAgents } from './consumer.js';
import { createDisruptionAgent } from './agents/disruption.js';
import { createRebookingAgent } from './agents/rebooking.js';
import { createBagAgent } from './agents/bags.js';

const policy = {
  mealAfterMinutes: config.mealAfterMinutes, hotelAfterMinutes: config.hotelAfterMinutes,
  mealAmount: config.mealAmount, hotelAmount: config.hotelAmount,
};

const agents = startAgents({
  brokers: config.kafkaBrokers,
  groupId: config.groupId,
  topicPrefix: config.topicPrefix,
  logger,
  handlers: {
    onFlightChange: createDisruptionAgent({ booking, baggage, policy, write: (f) => writeMessage(f), logger }),
    onBookingChange: createRebookingAgent({ booking, baggage, logger }),
    onBagScan: createBagAgent({ booking, baggage, logger }),
  },
});

const app = express();
app.disable('x-powered-by');
app.get('/health', (_req, res) => res.json({
  status: 'ok', kafka: agents.state.status, lastEventAt: agents.state.lastEventAt,
  deadLettered: agents.state.deadLettered, llm: config.llmProvider === 'none' ? 'off (templates)' : config.llmProvider,
}));
app.get('/metrics', async (_req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

const server = app.listen(config.port, () => logger.info({ port: config.port, llm: config.llmProvider }, 'agent-service up'));

const shutdown = async (signal) => {
  logger.info({ signal }, 'shutting down');
  await agents.stop();
  server.close(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
