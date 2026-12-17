import type { ErrorRequestHandler, Request, RequestHandler, Response } from 'express';
import type { ZodType, ZodTypeDef } from 'zod';

/**
 * An error whose message is safe to show to the user. Services throw it for
 * bad input (400 by default) or missing records (404); the global error
 * handler turns it into a `{ success: false, error }` response.
 */
export class AppError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function ok<T>(res: Response, data: T) {
  return res.json({ success: true, data });
}

export function fail(res: Response, status: number, message: string) {
  return res.status(status).json({ success: false, error: { message } });
}

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Validate a request payload; throws a 400 AppError with the given message. */
export function parseBody<T>(schema: ZodType<T, ZodTypeDef, unknown>, body: unknown, message?: string): T {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    throw new AppError(message ?? parsed.error.issues[0]?.message ?? 'Invalid request.');
  }
  return parsed.data;
}

/** Return the value, or throw a 404 AppError when it is missing. */
export function found<T>(value: T | null | undefined, message: string): T {
  if (value === null || value === undefined) {
    throw new AppError(message, 404);
  }
  return value;
}

/**
 * Wrap a route handler: a returned value becomes the `ok()` payload, and any
 * thrown error (sync or async) is forwarded to the error handler. Handlers
 * that write the response themselves (SSE) simply return nothing.
 */
type Params = Record<string, string>;

export function handle(handler: (req: Request<Params>, res: Response) => unknown): RequestHandler<Params> {
  return (req, res, next) => {
    Promise.resolve()
      .then(() => handler(req, res))
      .then((data) => {
        if (data !== undefined && !res.headersSent) {
          ok(res, data);
        }
      })
      .catch(next);
  };
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }
  const rawStatus = (error as { status?: unknown })?.status;
  const status = error instanceof AppError
    ? error.status
    : (typeof rawStatus === 'number' && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500);
  if (status >= 500) {
    console.error(error);
  }
  return fail(res, status, errorMessage(error, 'Unexpected server error.'));
};
