import { Router } from 'express';
import { z } from 'zod';
import { isValidAccessToken } from '../middleware/auth.js';
import { AppError, handle, parseBody } from '../utils/http.js';

const loginSchema = z.object({ token: z.string().min(1) });

export const authRouter = Router();

authRouter.post('/login', handle((req) => {
  const { token } = parseBody(loginSchema, req.body, 'Token is required.');
  if (!isValidAccessToken(token)) {
    throw new AppError('Invalid token.', 401);
  }
  return { token };
}));
