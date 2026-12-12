import { z } from 'zod';
import { STAGES, KINDS } from './db.js';

const pnr = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/, 'PNR must be 6 letters or digits');

export const scanSchema = z.object({
  scanId: z.string().trim().min(3).max(80).optional(),
  tag: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{6,20}$/, 'invalid bag tag'),
  stage: z.enum(STAGES),
  airport: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'airport like COK'),
  location: z.string().trim().max(80).default(''),
  scannedAt: z.coerce.date().optional(),
});

export const notificationSchema = z.object({
  pnr,
  kind: z.enum(KINDS),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(600),
  dedupeKey: z.string().trim().min(3).max(120).optional(),
});

export const markReadSchema = z.object({ ids: z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(1).max(100) });
export const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) });
export const retagSchema = z.object({ pnr, flightNo: z.string().trim().min(3).max(10) });
