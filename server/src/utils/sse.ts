import type { Response } from 'express';
import { errorMessage } from './http.js';

type SseSend = (payload: Record<string, unknown>) => void;

/**
 * Stream a Server-Sent Events response. Every frame is `data: <json>`.
 * `run` pushes intermediate frames (e.g. `{ type: 'delta', content }`) through
 * `send`; whatever it resolves to is merged into the final `{ type: 'done' }`
 * frame, and a thrown error becomes `{ type: 'error', error }`.
 */
export async function streamSse(
  res: Response,
  run: (send: SseSend) => Promise<Record<string, unknown> | void>,
  fallbackError = 'Request failed.',
) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const send: SseSend = (payload) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const extra = await run(send);
    send({ type: 'done', ...(extra ?? {}) });
  } catch (error) {
    send({ type: 'error', error: errorMessage(error, fallbackError) });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}

/** Convenience for plain text streams: forwards chunks as `delta` frames. */
export function deltaSender(send: SseSend) {
  return (content: string) => send({ type: 'delta', content });
}
