import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import mongoose from 'mongoose';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound: RequestHandler = (_req, _res, next) => {
  next(new HttpError(404, 'The requested endpoint does not exist.', 'NOT_FOUND'));
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
    return;
  }
  if (err instanceof ZodError) {
    const details = err.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    const first = details[0];
    res.status(400).json({
      error: first ? `${first.field ? first.field + ': ' : ''}${first.message}` : 'Invalid data.',
      code: 'VALIDATION_ERROR',
      details,
    });
    return;
  }
  if (err instanceof mongoose.Error.CastError) {
    res.status(400).json({ error: `Invalid ${err.path}.`, code: 'INVALID_ID' });
    return;
  }
  if (err?.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'value';
    res.status(409).json({ error: `A record with this ${field} already exists.`, code: 'DUPLICATE' });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Malformed JSON body.', code: 'BAD_JSON' });
    return;
  }
  console.error('[unhandled error]', err);
  res.status(500).json({ error: 'An unexpected server error occurred.', code: 'SERVER_ERROR' });
};
