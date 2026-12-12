import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import { generateSpeech } from './ai/speech.js';

const MEDIA_ROUTE_PREFIX = '/api/media';

/** `/api/media/<file>` — audio and image directories are both served there. */
export function getMediaUrl(fileName: string) {
  return `${MEDIA_ROUTE_PREFIX}/${encodeURIComponent(path.basename(fileName))}`;
}

function audioPath(fileName: string) {
  return path.join(env.audioDirectory, path.basename(fileName));
}

export function hasAudioFile(fileName: string) {
  return fs.existsSync(audioPath(fileName));
}

export function deleteAudioFile(fileName?: string) {
  if (fileName) {
    fs.rmSync(audioPath(fileName), { force: true });
  }
}

/**
 * Make sure `fileName` holds speech for `text` (synthesized once with the
 * audio-model chain). `force` regenerates an existing file.
 */
export async function ensureAudioFile(fileName: string, text: string, force = false) {
  const absolutePath = audioPath(fileName);
  if (force) {
    fs.rmSync(absolutePath, { force: true });
  }
  if (!fs.existsSync(absolutePath)) {
    fs.mkdirSync(env.audioDirectory, { recursive: true });
    fs.writeFileSync(absolutePath, await generateSpeech(text));
  }
  return getMediaUrl(fileName);
}

/**
 * Speech for arbitrary text, cached on disk under a content hash so the same
 * text is synthesized only once (quiz questions, search results, examples).
 */
export function getSpeechUrl(text: string, force = false) {
  const hash = createHash('sha1').update(text.trim()).digest('hex').slice(0, 16);
  return ensureAudioFile(`quiz-${hash}.mp3`, text.trim(), force);
}
