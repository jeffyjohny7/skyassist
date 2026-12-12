const env = process.env;

export const config = {
  port: Number(env.PORT ?? 4103),
  logLevel: env.LOG_LEVEL ?? 'info',
  bookingUrl: env.BOOKING_URL ?? 'http://localhost:4101',
  baggageUrl: env.BAGGAGE_URL ?? 'http://localhost:4102',
  serviceToken: env.SERVICE_TOKEN ?? 'dev-service-token-change-me',
  kafkaBrokers: (env.KAFKA_BROKERS ?? 'localhost:9094').split(','),
  topicPrefix: env.CDC_TOPIC_PREFIX ?? 'skyassist',
  // ONE shared group: Kafka gives each event to exactly one agent instance (scale out = run more copies).
  groupId: env.AGENT_GROUP_ID ?? 'skyassist-agents',
  // Optional LLM for wording only. Without a key, clear templates are used (the rules never depend on it).
  // Provider is picked from whichever key is set, or forced with LLM_PROVIDER=openai|anthropic|none.
  llmProvider: env.LLM_PROVIDER ?? (env.OPENAI_API_KEY ? 'openai' : env.ANTHROPIC_API_KEY ? 'anthropic' : 'none'),
  openaiApiKey: env.OPENAI_API_KEY ?? '',
  openaiModel: env.OPENAI_MODEL ?? 'gpt-5.4-mini',
  anthropicApiKey: env.ANTHROPIC_API_KEY ?? '',
  anthropicModel: env.ANTHROPIC_MODEL ?? 'claude-haiku-5-5',
  // Times in passenger messages: the departure airports' zone (the server itself may run on UTC)
  timeZone: env.AIRLINE_TIMEZONE ?? 'Asia/Kolkata',
  // Care policy (airline rules, not AI decisions)
  mealAfterMinutes: Number(env.MEAL_AFTER_MINUTES ?? 120),
  hotelAfterMinutes: Number(env.HOTEL_AFTER_MINUTES ?? 240),
  mealAmount: Number(env.MEAL_AMOUNT ?? 800),
  hotelAmount: Number(env.HOTEL_AMOUNT ?? 4500),
};

if (env.NODE_ENV === 'production' && config.serviceToken.startsWith('dev-')) {
  throw new Error('Refusing to start in production with a development SERVICE_TOKEN');
}
