import { createClient, downloadBuffer, isDashScopeBaseUrl, parseExtraBody, postDashScope, runModelChain } from './modelChain.js';
import type { SettingsModelEntry } from '../../types/models.js';

const OPENAI_TTS_VOICES = ['alloy', 'echo', 'fable', 'nova', 'onyx', 'shimmer'];
const QWEN_TTS_VOICES = ['Cherry', 'Stella', 'Ethan'];
/** The only voice the token-plan MaaS gateway serves for qwen-audio TTS. */
const DASHSCOPE_TTS_DEFAULT_VOICE = 'longanhuan_v3.6';

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function isQwenTts(model: string) {
  const normalized = model.toLowerCase();
  return normalized.includes('qwen') && normalized.includes('tts');
}

function isOpenAITts(model: string) {
  const normalized = model.trim().toLowerCase();
  return normalized.startsWith('tts-') || normalized === 'gpt-4o-mini-tts';
}

function pickVoice(model: string) {
  if (isQwenTts(model)) {
    return pickRandom(QWEN_TTS_VOICES);
  }
  return isOpenAITts(model) ? pickRandom(OPENAI_TTS_VOICES) : 'alloy';
}

/** `{ output: { audio: { url } } }` — DashScope-style JSON TTS responses. */
function extractAudioUrl(json: unknown): string | null {
  const url = (json as { output?: { audio?: { url?: unknown } } } | null)?.output?.audio?.url;
  return typeof url === 'string' && url ? url : null;
}

/**
 * DashScope native TTS: POST /api/v1/services/audio/tts/SpeechSynthesizer.
 * extraBody.voice / format / sampleRate override the defaults.
 */
async function synthesizeViaDashScope(entry: SettingsModelEntry, text: string): Promise<Buffer> {
  const extra = parseExtraBody(entry.extraBody);
  const data = await postDashScope(entry, '/api/v1/services/audio/tts/SpeechSynthesizer', {
    model: entry.model,
    input: {
      text,
      voice: String(extra.voice ?? DASHSCOPE_TTS_DEFAULT_VOICE),
      format: String(extra.format ?? 'wav'),
      sample_rate: Number(extra.sampleRate ?? 24000),
    },
  }, 'TTS');

  const audioUrl = extractAudioUrl(data);
  if (!audioUrl) {
    throw new Error(`DashScope TTS returned no audio URL. ${JSON.stringify(data).slice(0, 400)}`);
  }
  return downloadBuffer(audioUrl, 'TTS audio');
}

/** Synthesize speech with one specific model entry. */
export async function synthesizeSpeech(entry: SettingsModelEntry, input: string): Promise<Buffer> {
  if (isDashScopeBaseUrl(entry.baseUrl)) {
    return synthesizeViaDashScope(entry, input);
  }

  const response = await createClient(entry).audio.speech.create(
    {
      model: entry.model,
      voice: pickVoice(entry.model),
      input,
      response_format: 'mp3',
      ...parseExtraBody(entry.extraBody),
    },
    // Qwen TTS on OpenAI-compatible gateways answers with a JSON download link.
    isQwenTts(entry.model) ? { headers: { Accept: 'application/json' } } : undefined,
  );

  let buffer: Buffer;
  if ((response.headers.get('content-type') ?? '').includes('application/json')) {
    const audioUrl = extractAudioUrl(await response.json());
    if (!audioUrl) {
      throw new Error('TTS endpoint returned JSON but no audio URL was found in the response.');
    }
    buffer = await downloadBuffer(audioUrl, 'TTS audio');
  } else {
    buffer = Buffer.from(await response.arrayBuffer());
  }

  if (!buffer.length) {
    throw new Error('Empty audio payload.');
  }
  return buffer;
}

/** Synthesize speech with the configured audio-model chain. */
export function generateSpeech(input: string): Promise<Buffer> {
  return runModelChain('audio', (entry) => synthesizeSpeech(entry, input));
}
