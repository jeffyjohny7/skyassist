import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message ?? code);
    this.status = status;
    this.code = code;
  }
}

// One place that turns any failure into a clean JSON answer.
export function errorHandler(logger) {
  return (err, req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.code, message: err.message });
    if (err instanceof ZodError) return res.status(400).json({ error: 'INVALID_INPUT', details: err.issues.map((i) => i.message) });
    if (['23514', '22P02', '23502', '23505'].includes(err.code)) {
      return res.status(400).json({ error: 'REJECTED_BY_DATABASE', message: err.detail ?? err.message });
    }
    logger.error({ err: err.message }, 'unhandled error');
    res.status(500).json({ error: 'INTERNAL_ERROR' });
  };
}
