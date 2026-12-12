import { MongoClient } from 'mongodb';
import { config } from './config.js';

export const client = new MongoClient(config.mongoUrl, { serverSelectionTimeoutMS: 5000 });
export const STAGES = ['CHECK_IN', 'SECURITY', 'LOADED', 'ARRIVED'];
export const KINDS = ['DELAY', 'GATE', 'REBOOKING', 'VOUCHER', 'BAG', 'INFO'];

// "Flexible" does not mean "anything goes": each collection gets a JSON-schema validator,
// so a document missing a PNR or with an unknown stage is rejected by MongoDB itself.
const pnr = { bsonType: 'string', pattern: '^[A-Z0-9]{6}$' };
const SCHEMAS = {
  bags: {
    bsonType: 'object',
    required: ['tag', 'pnr', 'flightNo', 'createdAt'],
    properties: {
      tag: { bsonType: 'string', pattern: '^[A-Z0-9-]{6,20}$' },
      pnr,
      flightNo: { bsonType: 'string' },
      weightKg: { bsonType: ['double', 'int'], minimum: 0, maximum: 50 },
      createdAt: { bsonType: 'date' },
    },
  },
  bag_scans: {
    bsonType: 'object',
    required: ['scanId', 'tag', 'pnr', 'flightNo', 'stage', 'airport', 'scannedAt'],
    properties: {
      scanId: { bsonType: 'string' },
      tag: { bsonType: 'string' },
      pnr,
      flightNo: { bsonType: 'string' },
      stage: { enum: STAGES },
      airport: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
      location: { bsonType: 'string' },
      scannedAt: { bsonType: 'date' },
    },
  },
  notifications: {
    bsonType: 'object',
    required: ['pnr', 'kind', 'title', 'body', 'createdAt'],
    properties: {
      pnr,
      kind: { enum: KINDS },
      title: { bsonType: 'string', maxLength: 120 },
      body: { bsonType: 'string', maxLength: 600 },
      dedupeKey: { bsonType: 'string' },
      createdAt: { bsonType: 'date' },
      readAt: { bsonType: ['date', 'null'] },
    },
  },
};

export let db;
export const col = (name) => db.collection(name);

/**
 * Connect, waiting for the replica set to elect a primary (writes need one),
 * then make sure collections, validators and indexes exist. Safe to run on every start.
 */
export async function connectMongo(logger) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await client.connect();
      const hello = await client.db('admin').command({ hello: 1 });
      if (!hello.isWritablePrimary) throw new Error('replica set has no primary yet');
      break;
    } catch (err) {
      if (attempt >= 15) throw err;
      logger.warn({ attempt, err: err.message || err.code }, 'MongoDB not ready, retrying in 2s');
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  db = client.db(config.mongoDb);

  for (const [name, $jsonSchema] of Object.entries(SCHEMAS)) {
    const exists = (await db.listCollections({ name }, { nameOnly: true }).toArray()).length > 0;
    if (exists) await db.command({ collMod: name, validator: { $jsonSchema } });
    else await db.createCollection(name, { validator: { $jsonSchema } });
  }

  await col('bags').createIndex({ tag: 1 }, { unique: true });
  await col('bags').createIndex({ pnr: 1 });
  await col('bag_scans').createIndex({ scanId: 1 }, { unique: true }); // same scan twice = stored once
  await col('bag_scans').createIndex({ tag: 1, scannedAt: 1 });
  await col('notifications').createIndex({ pnr: 1, createdAt: -1 });
  await col('notifications').createIndex({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
  logger.info({ db: config.mongoDb }, 'MongoDB ready');
}
