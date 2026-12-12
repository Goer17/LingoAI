import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';

/**
 * Offline dictionary data bundled with the app (Youdao corpus):
 * - `common-words.json`: ~126k words, most frequent first (autocomplete).
 * - `common-pronunciations.json`: lowercase word → IPA (without slashes).
 * - `server/data/audio/common/{word}.mp3`: real recordings, preferred over TTS.
 * Both JSON files are downloaded by the scripts in `server/scripts/`.
 */

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const commonAudioDir = path.join(env.audioDirectory, 'common');

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, file), 'utf8')) as T;
  } catch {
    // Missing data file: autocomplete / IPA simply fall back to the LLM output.
    return fallback;
  }
}

const commonWords = readJson<string[]>('common-words.json', []);
const pronunciations = readJson<Record<string, string>>('common-pronunciations.json', {});

/** Prefix autocomplete over the frequency-ordered word list. */
export function suggestWords(prefix: string, limit = 8): string[] {
  const normalized = prefix.trim().toLowerCase();
  if (!normalized) {
    return [];
  }

  const matches: string[] = [];
  for (const word of commonWords) {
    if (word.startsWith(normalized)) {
      matches.push(word);
      if (matches.length >= limit) {
        break;
      }
    }
  }
  return matches;
}

/**
 * IPA for a word or phrase, preferring the bundled data over the LLM:
 * an exact hit, or a phrase spliced from its tokens (first variant of each).
 * Returns null when any token is unknown.
 */
export function resolvePronunciation(text: string): string | null {
  const exact = pronunciations[text.trim().toLowerCase()];
  if (exact) {
    return `/${exact}/`;
  }

  const tokens = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length < 2) {
    return null;
  }

  const parts: string[] = [];
  for (const token of tokens) {
    const ipa = pronunciations[token];
    if (!ipa) {
      return null;
    }
    // Youdao separates weak/strong forms with ";" — keep the first one.
    parts.push(ipa.split(';')[0].trim());
  }
  return `/${parts.join(' ')}/`;
}

/** Media URL of the bundled recording for a single word, or null. */
export function getCommonAudioUrl(word: string): string | null {
  const normalized = word.trim().toLowerCase();
  if (!normalized) {
    return null;
  }

  try {
    // Files under 1 KB are failed downloads (error pages / empty clips).
    if (fs.statSync(path.join(commonAudioDir, `${normalized}.mp3`)).size <= 1000) {
      return null;
    }
  } catch {
    return null;
  }
  return `/api/media/common/${encodeURIComponent(normalized)}.mp3`;
}
