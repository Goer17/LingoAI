import { createClient, downloadBuffer, isDashScopeBaseUrl, parseExtraBody, postDashScope, runModelChain } from './modelChain.js';
import type { SettingsModelEntry } from '../../types/models.js';

/**
 * DashScope native image generation:
 * POST /api/v1/services/aigc/multimodal-generation/generation, sizes written
 * as "1024*1024". The image URL sits in output.choices[0].message.content as
 * an item with an `image` string (with or without `type: 'image'`).
 */
async function generateViaDashScope(entry: SettingsModelEntry, prompt: string): Promise<Buffer> {
  const extra = parseExtraBody(entry.extraBody);
  const size = String(extra.size ?? '1024x1024').trim().replace(/(\d+)x(\d+)/i, '$1*$2');
  const data = await postDashScope(entry, '/api/v1/services/aigc/multimodal-generation/generation', {
    model: entry.model,
    input: { messages: [{ role: 'user', content: [{ text: prompt }] }] },
    parameters: { ...extra, n: 1, size },
  }, 'image generation');

  const content = (data as { output?: { choices?: Array<{ message?: { content?: unknown } }> } } | null)
    ?.output?.choices?.[0]?.message?.content;
  const imageUrl = (Array.isArray(content) ? content : [])
    .map((item) => (item as { image?: unknown } | null)?.image)
    .find((image): image is string => typeof image === 'string' && image.length > 0);
  if (!imageUrl) {
    throw new Error(`DashScope image generation returned no image. ${JSON.stringify(data).slice(0, 400)}`);
  }
  return downloadBuffer(imageUrl, 'generated image');
}

/** Generate one image with one specific model entry. */
export async function generateImageWith(entry: SettingsModelEntry, prompt: string): Promise<Buffer> {
  if (isDashScopeBaseUrl(entry.baseUrl)) {
    return generateViaDashScope(entry, prompt);
  }

  const response = await createClient(entry).images.generate({
    model: entry.model,
    prompt,
    n: 1,
    size: '1024x1024',
    ...parseExtraBody(entry.extraBody),
  });

  const first = response.data?.[0];
  if (first?.b64_json) {
    return Buffer.from(first.b64_json, 'base64');
  }
  if (first?.url) {
    return downloadBuffer(first.url, 'generated image');
  }
  throw new Error('Image model returned an empty payload.');
}

/** Generate one image with the configured image-model chain. */
export function generateImage(prompt: string): Promise<Buffer> {
  return runModelChain('image', (entry) => generateImageWith(entry, prompt));
}
