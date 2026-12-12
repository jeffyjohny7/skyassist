import { Router } from 'express';
import { col } from '../db.js';
import { HttpError } from '../errors.js';
import { requirePassenger } from '../auth.js';
import { scanSchema, retagSchema } from '../validation.js';
import { buildTimeline } from '../timeline.js';
import { scansIngested } from '../metrics.js';

export const bags = Router();

// The signed-in passenger's bags, each with its live scan timeline.
bags.get('/me/bags', requirePassenger, async (req, res) => {
  const myBags = await col('bags').find({ pnr: req.pnr }).sort({ tag: 1 }).toArray();
  const scans = await col('bag_scans')
    .find({ tag: { $in: myBags.map((b) => b.tag) } })
    .sort({ scannedAt: 1 })
    .toArray();
  res.json(myBags.map((bag) => buildTimeline(bag, scans.filter((s) => s.tag === bag.tag))));
});

/**
 * A scanner reports a bag at a stage (check-in, security, loading, arrival).
 * Idempotent: the same bag at the same stage and airport is stored once, however often it is scanned.
 * The scan copies the bag's PNR and flight, so anyone reading the event stream knows who to notify.
 */
bags.post('/scans', async (req, res) => {
  const input = scanSchema.parse(req.body);
  const bag = await col('bags').findOne({ tag: input.tag });
  if (!bag) throw new HttpError(404, 'BAG_NOT_FOUND');

  const scan = {
    scanId: input.scanId ?? `${input.tag}:${input.stage}:${input.airport}`,
    tag: input.tag,
    pnr: bag.pnr,
    flightNo: bag.flightNo,
    stage: input.stage,
    airport: input.airport,
    location: input.location,
    scannedAt: input.scannedAt ?? new Date(),
  };
  const result = await col('bag_scans').updateOne({ scanId: scan.scanId }, { $setOnInsert: scan }, { upsert: true });
  const created = result.upsertedCount === 1;
  scansIngested.inc({ stage: scan.stage, outcome: created ? 'new' : 'duplicate' });
  req.log.info({ tag: scan.tag, stage: scan.stage, airport: scan.airport, created }, 'bag scan');
  res.status(created ? 201 : 200).json({ created, scan });
});

// After a rebooking the bags must follow the passenger to the new flight (the agent calls this).
bags.post('/bags/retag', async (req, res) => {
  const { pnr, flightNo } = retagSchema.parse(req.body);
  const { modifiedCount } = await col('bags').updateMany({ pnr }, { $set: { flightNo } });
  res.json({ moved: modifiedCount, flightNo });
});
