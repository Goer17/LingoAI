import { createClient, parseExtraBody } from './modelChain.js';
import { generateImageWith } from './image.js';
import { synthesizeSpeech } from './speech.js';
import { errorMessage } from '../../utils/http.js';
import type { ModelCategory, SettingsModelEntry } from '../../types/models.js';

interface ModelTestResult {
  ok: boolean;
  latencyMs: number;
  sample?: string;
  error?: string;
}

function formatSize(bytes: number) {
  return bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} bytes`;
}

async function probe(category: ModelCategory, entry: SettingsModelEntry): Promise<string> {
  if (category === 'audio') {
    return formatSize((await synthesizeSpeech(entry, 'ok')).length);
  }

  if (category === 'image') {
    return formatSize((await generateImageWith(entry, 'a small grey square on a white background')).length);
  }

  const response = await createClient(entry).chat.completions.create({
    model: entry.model,
    messages: [{ role: 'user', content: 'Reply with the single word "ok".' }],
    ...parseExtraBody(entry.extraBody),
  });
  const content = response.choices[0]?.message?.content?.trim();
  if (!content) {
    throw new Error('Model returned no visible content (it may have exhausted its token budget on reasoning).');
  }
  return content.slice(0, 80);
}

/** Smoke-test one model entry from the Settings page (no fallback chain). */
export async function testModelEntry(category: ModelCategory, entry: SettingsModelEntry): Promise<ModelTestResult> {
  const startedAt = Date.now();
  try {
    const sample = await probe(category, entry);
    return { ok: true, latencyMs: Date.now() - startedAt, sample };
  } catch (error) {
    return { ok: false, latencyMs: Date.now() - startedAt, error: errorMessage(error, 'Test failed.') };
  }
}
