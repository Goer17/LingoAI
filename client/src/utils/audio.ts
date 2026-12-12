import { api } from '@/services/api';

/** Speech URLs by text; the server caches the files on disk, this saves the round trip. */
const speechUrls = new Map<string, string>();

export async function playAudio(url: string) {
  await new Audio(url).play();
}

/** Append a version so the browser refetches a regenerated file at the same URL. */
export function freshUrl(url: string) {
  return `${url}${url.includes('?') ? '&' : '?'}v=${Date.now()}`;
}

/** TTS for arbitrary text (search results, examples). */
export async function getSpeechUrl(text: string) {
  const key = text.trim();
  const cached = speechUrls.get(key);
  if (cached) {
    return cached;
  }

  const { audioUrl } = await api.speech(key);
  speechUrls.set(key, audioUrl);
  return audioUrl;
}

/** Synthesize the text again, replacing the cached clip. */
export async function regenerateSpeechUrl(text: string) {
  const key = text.trim();
  const audioUrl = freshUrl((await api.speech(key, true)).audioUrl);
  speechUrls.set(key, audioUrl);
  return audioUrl;
}
