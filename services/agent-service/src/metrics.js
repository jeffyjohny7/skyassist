import client from 'prom-client';

export const register = new client.Registry();
client.collectDefaultMetrics({ register });

export const eventsHandled = new client.Counter({
  name: 'agent_events_total', help: 'CDC events seen by the agents', labelNames: ['topic', 'result'], registers: [register],
});
export const actions = new client.Counter({
  name: 'agent_actions_total', help: 'Things the agents did', labelNames: ['agent', 'action', 'result'], registers: [register],
});
export const messageSource = new client.Counter({
  name: 'agent_message_source_total', help: 'Who wrote the passenger message', labelNames: ['source'], registers: [register],
});
export const handleSeconds = new client.Histogram({
  name: 'agent_handle_seconds', help: 'Time to handle one event end to end', labelNames: ['agent'],
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5], registers: [register],
});
