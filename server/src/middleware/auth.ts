import fs from 'node:fs';
import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { fail } from '../utils/http.js';

let cachedToken: string | null = null;

/** The single access token lives in `.token` at the repository root. */
export function isValidAccessToken(token: string) {
  cachedToken ??= fs.readFileSync(env.tokenPath, 'utf8').trim();
  return Boolean(token) && token.trim() === cachedToken;
}

const PUBLIC_PATHS = new Set(['/auth/login', '/health']);

/** Mounted on `/api`: everything except login, health and media needs the token. */
export const requireAccessToken: RequestHandler = (req, res, next) => {
  if (PUBLIC_PATHS.has(req.path) || req.path.startsWith('/media/')) {
    return next();
  }

  if (!isValidAccessToken(req.header('x-access-token') ?? '')) {
    return fail(res, 401, 'Unauthorized.');
  }
  return next();
};
