import { getStoredAccessToken } from './http';

/** One `data: <json>` frame of a server-sent event stream. */
interface SseFrame {
  type: string;
  content?: string;
  error?: string;
  [key: string]: unknown;
}

/**
 * POST to a streaming endpoint and dispatch every SSE frame to `onFrame`.
 * Server frames: `delta` (text chunk), feature-specific frames, then exactly
 * one `done` (resolved) or `error` (thrown).
 */
export async function postStream(path: string, body: unknown, onFrame: (frame: SseFrame) => void): Promise<SseFrame> {
  const token = getStoredAccessToken();
  const response = await fetch(`/api${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'x-access-token': token } : {}),
    },
    body: JSON.stringify(body),
  });

  if (!response.ok || !response.body) {
    // Surface the server's validation / auth message when there is one.
    const payload = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(payload?.error?.message || `Request failed (HTTP ${response.status}).`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop() ?? '';

    for (const event of events) {
      const line = event.split('\n').map((item) => item.trim()).find((item) => item.startsWith('data:'));
      if (!line) {
        continue;
      }

      const frame = JSON.parse(line.slice(5).trim()) as SseFrame;
      if (frame.type === 'error') {
        throw new Error(frame.error || 'Request failed.');
      }
      if (frame.type === 'done') {
        return frame;
      }
      onFrame(frame);
    }
  }

  throw new Error('The stream ended unexpectedly.');
}

/** Stream plain text: `onDelta` gets each chunk; resolves with the `done` frame. */
export function postTextStream(path: string, body: unknown, onDelta: (chunk: string) => void) {
  return postStream(path, body, (frame) => {
    if (frame.type === 'delta' && frame.content) {
      onDelta(frame.content);
    }
  });
}
