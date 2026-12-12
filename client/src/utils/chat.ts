import type { ChatMessage } from '@/types/models';

function localId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function localMessage(role: ChatMessage['role'], content: string): ChatMessage {
  return { id: `local-${role}-${localId()}`, role, content, createdAt: new Date().toISOString() };
}

/**
 * Optimistic streamed chat on an item's `chatHistory`: the question and an
 * empty reply bubble appear immediately, chunks fill the bubble, and a failure
 * replaces it with the error message (then rethrows).
 */
export async function runOptimisticChat(
  apply: (update: (history: ChatMessage[]) => ChatMessage[]) => void,
  message: string,
  stream: (onDelta: (chunk: string) => void) => Promise<unknown>,
) {
  const question = localMessage('user', message);
  const reply = localMessage('assistant', '');
  apply((history) => [...history, question, reply]);

  const patchReply = (patch: (content: string) => string) => apply((history) => history.map((item) => (
    item.id === reply.id ? { ...item, content: patch(item.content) } : item
  )));

  try {
    await stream((chunk) => patchReply((content) => content + chunk));
  } catch (error) {
    patchReply(() => (error instanceof Error ? error.message : 'Chat failed.'));
    throw error;
  }
}
