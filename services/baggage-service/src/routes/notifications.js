import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { col } from '../db.js';
import { requirePassenger } from '../auth.js';
import { notificationSchema, markReadSchema, listQuery } from '../validation.js';
import { notificationsCreated } from '../metrics.js';

export const notifications = Router();

const toNotification = (n) => ({
  id: String(n._id), kind: n.kind, title: n.title, body: n.body, createdAt: n.createdAt, readAt: n.readAt ?? null,
});

/**
 * Created by the agent service (delay alerts, voucher unlocked, bag updates).
 * With a dedupeKey, sending the same notification twice stores it once.
 */
notifications.post('/notifications', async (req, res) => {
  const input = notificationSchema.parse(req.body);
  const doc = { ...input, createdAt: new Date(), readAt: null };
  let created = true;
  let id;
  if (input.dedupeKey) {
    const r = await col('notifications').updateOne({ dedupeKey: input.dedupeKey }, { $setOnInsert: doc }, { upsert: true });
    created = r.upsertedCount === 1;
    id = r.upsertedId ?? (await col('notifications').findOne({ dedupeKey: input.dedupeKey }, { projection: { _id: 1 } }))._id;
  } else {
    id = (await col('notifications').insertOne(doc)).insertedId;
  }
  if (created) notificationsCreated.inc({ kind: input.kind });
  const saved = await col('notifications').findOne({ _id: id });
  res.status(created ? 201 : 200).json({ created, notification: toNotification(saved) });
});

notifications.get('/me/notifications', requirePassenger, async (req, res) => {
  const { limit } = listQuery.parse(req.query);
  const list = await col('notifications').find({ pnr: req.pnr }).sort({ createdAt: -1 }).limit(limit).toArray();
  res.json(list.map(toNotification));
});

// Mark as read. The pnr filter means a passenger can only ever touch their own notifications.
notifications.post('/me/notifications/read', requirePassenger, async (req, res) => {
  const { ids } = markReadSchema.parse(req.body);
  const { modifiedCount } = await col('notifications').updateMany(
    { _id: { $in: ids.map((i) => new ObjectId(i)) }, pnr: req.pnr, readAt: null },
    { $set: { readAt: new Date() } },
  );
  res.json({ marked: modifiedCount });
});
