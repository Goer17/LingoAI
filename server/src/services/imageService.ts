import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import { sentenceImageRepository } from '../db/repositories.js';
import { createMatchSentencePrompt } from '../prompts/matchSentencePrompt.js';
import {
  createSentenceImagePrompt,
  createSentenceImageSceneMaterialPrompt,
  createSentenceImageSceneSystemPrompt,
} from '../prompts/sentenceImagePrompt.js';
import type { Meaning, SentenceImage } from '../types/models.js';
import { createId } from '../utils/id.js';
import { collapseSpaces, normalizeKey, nowIso } from '../utils/text.js';
import { generateImage } from './ai/image.js';
import { completeChat, matchSentenceCandidates } from './ai/llm.js';
import { getMediaUrl } from './audioService.js';
import { findWordByText } from './vocabularyService.js';

/** Recent images offered to the model as "close enough" matches. */
const FUZZY_MATCH_CANDIDATE_LIMIT = 24;

interface SentenceImageOptions {
  /** Target word, used to pick the meaning the picture should convey. */
  word?: string;
  /** Gloss of the single meaning the sentence illustrates (overrides the lookup). */
  meaning?: string;
  /** Skip every cache and generate a new picture. */
  force?: boolean;
}

interface SentenceImageResult {
  imageUrl: string;
  source: 'exact' | 'fuzzy' | 'generated';
}

function isJpeg(buffer: Buffer) {
  return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

function saveSentenceImage(sentence: string, imageFile: string) {
  const now = nowIso();
  const entry: SentenceImage = {
    id: createId('simg'),
    sentence: collapseSpaces(sentence),
    normalizedSentence: normalizeKey(sentence),
    imageFile,
    createdAt: now,
    updatedAt: now,
  };
  sentenceImageRepository.save(entry);
}

/** Cached picture for exactly this sentence, if any. */
export function findSentenceImageUrl(sentence: string): string | null {
  const existing = sentenceImageRepository.getBySentence(normalizeKey(sentence));
  return existing ? getMediaUrl(existing.imageFile) : null;
}

/**
 * Picture for a sentence: exact cache hit → a recent picture the model judges
 * to show the same scene (aliased for next time) → a freshly generated one.
 */
export async function getOrCreateSentenceImage(sentence: string, options: SentenceImageOptions = {}): Promise<SentenceImageResult> {
  if (!sentence.trim()) {
    throw new Error('Sentence is required.');
  }

  if (!options.force) {
    const exact = findSentenceImageUrl(sentence);
    if (exact) {
      return { imageUrl: exact, source: 'exact' };
    }

    const matched = await findFuzzyMatch(sentence);
    if (matched) {
      saveSentenceImage(sentence, matched.imageFile);
      return { imageUrl: getMediaUrl(matched.imageFile), source: 'fuzzy' };
    }
  }

  const image = await generateImage(await buildImagePrompt(sentence, options.word, options.meaning));
  fs.mkdirSync(env.imageDirectory, { recursive: true });
  // DashScope returns PNG, OpenAI-compatible providers JPEG: name by content.
  const imageFile = `sentence-image-${createId('img')}.${isJpeg(image) ? 'jpg' : 'png'}`;
  fs.writeFileSync(path.join(env.imageDirectory, imageFile), image);
  saveSentenceImage(sentence, imageFile);
  return { imageUrl: getMediaUrl(imageFile), source: 'generated' };
}

async function findFuzzyMatch(sentence: string): Promise<SentenceImage | null> {
  const normalized = normalizeKey(sentence);
  const seenFiles = new Set<string>();
  const candidates = sentenceImageRepository
    .list()
    .filter((item) => {
      if (item.normalizedSentence === normalized || seenFiles.has(item.imageFile)) {
        return false;
      }
      seenFiles.add(item.imageFile);
      return true;
    })
    .slice(0, FUZZY_MATCH_CANDIDATE_LIMIT);

  if (candidates.length === 0) {
    return null;
  }

  try {
    const { matchedIndices } = await matchSentenceCandidates(
      createMatchSentencePrompt(sentence, candidates.map((item) => item.sentence)),
    );
    return matchedIndices.map((index) => candidates[index]).find(Boolean) ?? null;
  } catch {
    // If the judgement fails, generate a fresh image instead.
    return null;
  }
}

/** "- pos: english (中文)" for one meaning. */
export function formatMeaningText(meaning: Meaning): string {
  const pos = meaning.partOfSpeech ? `${meaning.partOfSpeech}: ` : '';
  const zh = meaning.chineseMeaning ? ` (${meaning.chineseMeaning})` : '';
  return `- ${pos}${meaning.englishMeaning ?? ''}${zh}`;
}

/**
 * Gloss of the ONE meaning a sentence illustrates: the saved word's meaning
 * whose example is this sentence, else its first meaning.
 */
function resolveMeaningText(sentence: string, word?: string, explicit?: string): string | undefined {
  if (explicit?.trim()) {
    return explicit.trim();
  }

  const meanings = word?.trim() ? findWordByText(word)?.meanings ?? [] : [];
  const target = normalizeKey(sentence);
  const meaning = meanings.find((item) => item.example && normalizeKey(item.example) === target) ?? meanings[0];
  return meaning ? formatMeaningText(meaning) : undefined;
}

/**
 * The scene-design model reasons first and ends with `### text: <scene>`;
 * only the text after the last marker becomes the image prompt.
 */
function extractScene(reply: string): string | undefined {
  const parts = reply.split(/###\s*text\s*[:：]?/i);
  if (parts.length < 2) {
    return undefined;
  }
  const scene = parts[parts.length - 1].replace(/^[\s"']+/, '').replace(/[\s"']+$/, '');
  return scene || undefined;
}

async function buildImagePrompt(sentence: string, word?: string, meaning?: string): Promise<string> {
  try {
    const reply = await completeChat(
      createSentenceImageSceneMaterialPrompt(sentence, word, resolveMeaningText(sentence, word, meaning)),
      createSentenceImageSceneSystemPrompt(),
    );
    const scene = extractScene(reply.trim());
    if (scene) {
      return createSentenceImagePrompt(scene);
    }
  } catch {
    // Scene design failed: fall back to illustrating the raw sentence.
  }
  return createSentenceImagePrompt(sentence);
}

/**
 * Inline data URL for a stored question image (`/api/media/<file>`), so the
 * language model can look at it when re-judging an answer.
 */
export function getImageDataUrl(imageUrl?: string): string | undefined {
  const fileName = imageUrl ? path.basename(decodeURIComponent(imageUrl.split('/').pop() ?? '')) : '';
  const absolutePath = fileName ? path.join(env.imageDirectory, fileName) : '';
  if (!absolutePath || !fs.existsSync(absolutePath)) {
    return undefined;
  }

  const buffer = fs.readFileSync(absolutePath);
  return `data:image/${isJpeg(buffer) ? 'jpeg' : 'png'};base64,${buffer.toString('base64')}`;
}
