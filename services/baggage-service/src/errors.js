import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message ?? code);
    this.status = status;
    this.code = code;
  }
}

export function errorHandler(logger) {
  return (err, req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.code, message: err.message });
    if (err instanceof ZodError) return res.status(400).json({ error: 'INVALID_INPUT', details: err.issues.map((i) => i.message) });
    if (err.code === 121) return res.status(400).json({ error: 'REJECTED_BY_DATABASE', message: 'document failed schema validation' });
    if (err.code === 11000) return res.status(409).json({ error: 'DUPLICATE' });
    logger.error({ err: err.message || err.code }, 'unhandled error');
    res.status(500).json({ error: 'INTERNAL_ERROR' });
  };
}
