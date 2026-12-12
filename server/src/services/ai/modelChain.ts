import OpenAI from 'openai';
import { getActiveModelEntries } from '../settingsService.js';
import type { ModelCategory, SettingsModelEntry } from '../../types/models.js';

/**
 * Per-request ceiling for LLM / TTS / image calls. A hung upstream should
 * fail the request (and thus the learning task) so the user can Retry instead
 * of waiting forever on a pending task.
 */
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

export function parseExtraBody(json: string | undefined): Record<string, unknown> {
  if (!json?.trim()) {
    return {};
  }
  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function createClient(entry: SettingsModelEntry) {
  return new OpenAI({ baseURL: entry.baseUrl, apiKey: entry.apiKey, timeout: REQUEST_TIMEOUT_MS });
}

/**
 * Aliyun Model Studio gateways (dashscope.aliyuncs.com and the dedicated
 * *.maas.aliyuncs.com endpoints) expose native TTS / image APIs instead of
 * OpenAI's /audio/speech and /images/generations routes.
 */
export function isDashScopeBaseUrl(baseUrl: string): boolean {
  return /(?:maas|dashscope)\.aliyuncs\.com/i.test(baseUrl);
}

/** Thrown by `runModelChain` callbacks to stop the fallback (e.g. after streaming output). */
export class NoFallbackError extends Error {
  constructor(readonly original: unknown) {
    super(original instanceof Error ? original.message : String(original));
  }
}

/**
 * Try every active model of a category in priority order until one succeeds.
 * Any failure (network, upstream error, malformed output) falls through to the
 * next model; the final error keeps the last failure message.
 */
export async function runModelChain<T>(
  category: ModelCategory,
  call: (entry: SettingsModelEntry) => Promise<T>,
): Promise<T> {
  const entries = getActiveModelEntries(category);
  if (entries.length === 0) {
    const label = category.charAt(0).toUpperCase() + category.slice(1);
    throw new Error(`${label} model is not configured. Please pick one in Settings.`);
  }

  let lastError: unknown;
  for (const entry of entries) {
    try {
      return await call(entry);
    } catch (error) {
      if (error instanceof NoFallbackError) {
        throw error.original;
      }
      lastError = error;
    }
  }

  const detail = lastError instanceof Error ? lastError.message : String(lastError);
  const noun = entries.length === 1 ? `${category} model` : `${category} models`;
  throw new Error(`All ${entries.length} configured ${noun} failed. Last error: ${detail}`);
}

/** Download a binary payload referenced by URL (TTS / image providers). */
export async function downloadBuffer(url: string, what: string): Promise<Buffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`Failed to download ${what} (HTTP ${response.status}).`);
  }
  return Buffer.from(await response.arrayBuffer());
}

/** POST JSON to a DashScope native endpoint and return the parsed body. */
export async function postDashScope(entry: SettingsModelEntry, path: string, body: unknown, what: string) {
  const response = await fetch(`${new URL(entry.baseUrl).origin}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${entry.apiKey}`,
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`DashScope ${what} failed (HTTP ${response.status}). ${detail.slice(0, 300)}`);
  }
  return response.json() as Promise<unknown>;
}
