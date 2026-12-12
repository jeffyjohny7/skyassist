// npm run seed  ->  wipes and refills demo bags, scans and notifications (times relative to now).
import { client, connectMongo, col } from '../src/db.js';
import { logger } from '../src/logger.js';

await connectMongo(logger);
const minsAgo = (m) => new Date(Date.now() - m * 60_000);

await Promise.all(['bags', 'bag_scans', 'notifications'].map((c) => col(c).deleteMany({})));

const bags = [
  { tag: 'SA101-0001', pnr: 'K7Q2ZP', flightNo: 'SA 101', weightKg: 23 },
  { tag: 'SA101-0002', pnr: 'K7Q2ZP', flightNo: 'SA 101', weightKg: 18 },
  { tag: 'SA101-0003', pnr: 'M3X9LT', flightNo: 'SA 101', weightKg: 21 },
  { tag: 'SA101-0004', pnr: 'P4D8WN', flightNo: 'SA 101', weightKg: 15 },
  { tag: 'SA211-0001', pnr: 'T2R6BK', flightNo: 'SA 211', weightKg: 20 },
].map((b) => ({ ...b, createdAt: minsAgo(60) }));
await col('bags').insertMany(bags);

const scan = (tag, stage, airport, location, m) => {
  const bag = bags.find((b) => b.tag === tag);
  return { scanId: `${tag}:${stage}:${airport}`, tag, pnr: bag.pnr, flightNo: bag.flightNo, stage, airport, location, scannedAt: minsAgo(m) };
};
await col('bag_scans').insertMany([
  scan('SA101-0001', 'CHECK_IN', 'COK', 'Counter 12', 50),
  scan('SA101-0001', 'SECURITY', 'COK', 'Baggage screening B', 35),
  scan('SA101-0002', 'CHECK_IN', 'COK', 'Counter 12', 50),
  scan('SA101-0003', 'CHECK_IN', 'COK', 'Counter 14', 45),
  scan('SA101-0004', 'CHECK_IN', 'COK', 'Counter 9', 40),
  scan('SA211-0001', 'CHECK_IN', 'TRV', 'Counter 3', 30),
]);

await col('notifications').insertMany(['K7Q2ZP', 'M3X9LT', 'P4D8WN', 'T2R6BK'].map((pnr) => ({
  pnr, kind: 'INFO', title: 'You are checked in', body: 'We will alert you here if anything changes with your flight or bags.', createdAt: minsAgo(40), readAt: null,
})));

const counts = await Promise.all(['bags', 'bag_scans', 'notifications'].map(async (c) => [c, await col(c).countDocuments()]));
console.table(Object.fromEntries(counts)); // eslint-disable-line no-console
await client.close();
