import { z } from 'zod';

// Every input is checked before it reaches the database.
const pnr = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/, 'PNR must be 6 letters or digits');
const flightNo = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2} ?\d{1,4}$/, 'invalid flight number')
  .transform((s) => s.replace(/^([A-Z0-9]{2}) ?/, '$1 '));
const seatNo = z.string().trim().toUpperCase().regex(/^\d{1,2}[A-F]$/, 'invalid seat number');

export const verifySchema = z.object({ pnr, lastName: z.string().trim().min(1).max(60) });
export const flightParam = z.object({ flightNo });
export const seatChoiceSchema = z.object({ flightNo, seatNo });
export const issueVoucherSchema = z.object({
  pnr,
  type: z.enum(['MEAL', 'HOTEL']),
  amount: z.number().positive().max(50000),
  reason: z.string().trim().min(3).max(200),
  validHours: z.number().int().min(1).max(72).default(12),
});
export const redeemSchema = z.object({ code: z.string().trim().min(5).max(64) });
export const flightUpdateSchema = z.object({
  status: z.enum(['ON_TIME', 'DELAYED', 'BOARDING', 'DEPARTED', 'CANCELLED']).optional(),
  delayMinutes: z.number().int().min(0).max(24 * 60).optional(),
  gate: z.string().trim().regex(/^[A-Z]\d{1,2}$/, 'gate like B4').optional(),
}).refine((v) => Object.keys(v).length > 0, 'nothing to update');

export { pnr as pnrSchema, flightNo as flightNoSchema };
