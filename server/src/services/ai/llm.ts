import type OpenAI from 'openai';
import { z } from 'zod';
import { createClient, NoFallbackError, parseExtraBody, runModelChain } from './modelChain.js';
import type { QuizDraftQuestion, SearchResult, SettingsModelEntry } from '../../types/models.js';

// ---------------------------------------------------------------------------
// Output schemas for structured (JSON) calls.
// ---------------------------------------------------------------------------

/**
 * Optional string that tolerates `""`: models often emit empty strings for
 * fields they may omit. Normalized to undefined so downstream truthiness
 * checks keep working.
 */
const optionalString = z
  .string()
  .min(1)
  .or(z.literal(''))
  .transform((value) => (value === '' ? undefined : value))
  .optional();

const meaningSchema = z.object({
  partOfSpeech: z.string().min(1),
  englishMeaning: z.string().min(1),
  chineseMeaning: z.string().min(1),
  example: z.string().min(1),
  exampleTranslation: z.string().min(1),
});

const searchResultSchema = z.union([
  z.object({
    text: z.string().min(1),
    type: z.enum(['word', 'phrase']),
    found: z.literal(true),
    pronunciation: z.string().min(1),
    meanings: z.array(meaningSchema).min(1),
    derivatives: z.array(z.string()),
    ttsText: z.string().min(1),
    notFoundMessage: optionalString,
  }),
  z.object({
    text: z.string().min(1),
    type: z.enum(['word', 'phrase']),
    found: z.literal(false),
    pronunciation: z.string().min(1),
    meanings: z.array(meaningSchema).length(0),
    derivatives: z.array(z.string()).length(0),
    ttsText: z.string().min(1),
    notFoundMessage: z.string().min(1),
  }),
]);

const quizSchema = z.object({
  questions: z.array(z.object({
    type: z.enum(['fill_blank', 'listening']),
    word: z.string().min(1),
    sentence: z.string().min(1),
    maskedSentence: optionalString,
    answer: z.string().min(1),
    blankAnswers: z.array(z.string().min(1)).optional(),
    answerVariants: z.array(z.string().min(1)).optional(),
    candidates: z.array(z.string().min(1)).optional(),
    ttsText: optionalString,
  })).min(1),
});

const fillBlankRepairSchema = z.object({
  maskedSentence: z.string().min(1),
  answer: z.string().min(1),
});

const exampleFillBlankSchema = z.object({
  questions: z.array(z.object({
    answer: z.string().min(1),
    maskedSentence: optionalString,
    blankAnswers: z.array(z.string().min(1)).optional(),
  })).min(1),
});

const quizAppealSchema = z.object({
  acceptable: z.boolean(),
  reason: z.string().min(1),
});

const sentenceMatchSchema = z.object({
  matchedIndices: z.array(z.number()),
});

const readingSegmentsSchema = z.object({
  paragraphs: z.array(z.string().min(1)).min(1),
  summary: optionalString,
});

const expressionQuestionsSchema = z.object({
  questions: z.array(z.object({
    chinese: z.string().min(1),
    reference: z.string().min(1),
  })).min(1),
});

const translationJudgeSchema = z.object({
  isCorrect: z.boolean(),
  reason: z.string(),
  corrected: z.string(),
});

type Schema<T> = z.ZodType<T, z.ZodTypeDef, unknown>;

// ---------------------------------------------------------------------------
// Core request helpers.
// ---------------------------------------------------------------------------

function chatRequest(entry: SettingsModelEntry) {
  return { client: createClient(entry), model: entry.model, extraBody: parseExtraBody(entry.extraBody) };
}

/** JSON parsing + zod validation with a readable error message. */
function parseJsonContent<T>(content: string, parser: Schema<T>): T {
  if (!content.trim()) {
    throw new Error('The language model returned an empty response.');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(content);
  } catch {
    throw new Error('The language model returned invalid JSON (expected a JSON object).');
  }

  const parsed = parser.safeParse(payload);
  if (!parsed.success) {
    const details = parsed.error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.length > 0 ? issue.path.join('.') : '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`The language model returned a malformed response (${details}).`);
  }
  return parsed.data;
}

const JSON_SYSTEM_PROMPT = 'Return valid JSON only.';

type ReasoningEffort = 'low' | 'medium' | 'high';

interface JsonRequestOptions {
  imageDataUrl?: string;
  reasoningEffort?: ReasoningEffort;
}

/**
 * Structured call: `response_format: json_object`, validated with zod. With an
 * image the user turn becomes multimodal so the model can look at it.
 */
async function requestJson<T>(prompt: string, parser: Schema<T>, options: JsonRequestOptions = {}): Promise<T> {
  return runModelChain('language', async (entry) => {
    const { client, model, extraBody } = chatRequest(entry);
    const userContent = options.imageDataUrl
      ? [
          { type: 'text' as const, text: prompt },
          { type: 'image_url' as const, image_url: { url: options.imageDataUrl } },
        ]
      : prompt;

    const basePayload = {
      model,
      temperature: 0.3,
      response_format: { type: 'json_object' as const },
      messages: [
        { role: 'system' as const, content: JSON_SYSTEM_PROMPT },
        { role: 'user' as const, content: userContent },
      ],
      ...extraBody,
    };

    let response;
    if (options.reasoningEffort) {
      try {
        response = await client.chat.completions.create({
          ...basePayload,
          reasoning_effort: options.reasoningEffort,
        });
      } catch (error) {
        const status = (error as { status?: number } | null)?.status;
        if (status !== 400 && status !== 422) {
          throw error;
        }
        response = await client.chat.completions.create(basePayload);
      }
    } else {
      response = await client.chat.completions.create(basePayload);
    }

    return parseJsonContent(response.choices[0]?.message?.content ?? '', parser);
  });
}

// ---------------------------------------------------------------------------
// Structured features.
// ---------------------------------------------------------------------------

export function searchWord(prompt: string): Promise<SearchResult> {
  return requestJson(prompt, searchResultSchema);
}

export function generateQuiz(prompt: string): Promise<{ questions: QuizDraftQuestion[] }> {
  return requestJson(prompt, quizSchema);
}

/**
 * Streamed quiz generation, so the caller can report per-question progress:
 * `onQuestionStart(index)` fires as soon as the model starts emitting each
 * question object. Providers that reject `stream` + `response_format` throw;
 * callers fall back to `generateQuiz()`.
 */
export function generateQuizStreamed(
  prompt: string,
  onQuestionStart: (index: number) => void,
): Promise<{ questions: QuizDraftQuestion[] }> {
  return runModelChain('language', async (entry) => {
    const { client, model, extraBody } = chatRequest(entry);
    const stream = await client.chat.completions.create({
      model,
      temperature: 0.3,
      response_format: { type: 'json_object' },
      stream: true,
      messages: [
        { role: 'system', content: JSON_SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
      ...extraBody,
    });

    // Every question object starts with {"type": "…"}: counting them tells us
    // how many questions the model has begun emitting.
    const questionStart = /\{\s*"type"\s*:\s*"(?:fill_blank|listening)"/g;
    let content = '';
    let seen = 0;
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content ?? '';
      if (!delta) {
        continue;
      }
      content += delta;
      const count = content.match(questionStart)?.length ?? 0;
      while (seen < count) {
        onQuestionStart(seen);
        seen += 1;
      }
    }

    return parseJsonContent(content, quizSchema);
  });
}

export function generateFillBlankRepair(prompt: string): Promise<{ maskedSentence: string; answer: string }> {
  return requestJson(prompt, fillBlankRepairSchema);
}

export function generateExampleFillBlank(
  prompt: string,
): Promise<{ questions: Array<{ answer: string; maskedSentence?: string; blankAnswers?: string[] }> }> {
  return requestJson(prompt, exampleFillBlankSchema);
}

export function matchSentenceCandidates(prompt: string): Promise<{ matchedIndices: number[] }> {
  return requestJson(prompt, sentenceMatchSchema);
}

export function judgeQuizAppeal(prompt: string, imageDataUrl?: string): Promise<{ acceptable: boolean; reason: string }> {
  return requestJson(prompt, quizAppealSchema, { imageDataUrl });
}

export function generateExpressionQuestions(prompt: string): Promise<{ questions: Array<{ chinese: string; reference: string }> }> {
  return requestJson(prompt, expressionQuestionsSchema);
}

export function judgeTranslation(prompt: string): Promise<{ isCorrect: boolean; reason: string; corrected: string }> {
  return requestJson(prompt, translationJudgeSchema, { reasoningEffort: 'low' });
}

export function segmentReadingArticle(prompt: string): Promise<{ paragraphs: string[]; summary?: string }> {
  return requestJson(prompt, readingSegmentsSchema);
}

// ---------------------------------------------------------------------------
// Free-form chat.
// ---------------------------------------------------------------------------

/** Non-streaming chat completion; `systemPrompt` is sent as the system message. */
export function completeChat(prompt: string, systemPrompt?: string): Promise<string> {
  return runModelChain('language', async (entry) => {
    const { client, model, extraBody } = chatRequest(entry);
    const response = await client.chat.completions.create({
      model,
      temperature: 0.6,
      messages: [
        ...(systemPrompt?.trim() ? [{ role: 'system' as const, content: systemPrompt.trim() }] : []),
        { role: 'user' as const, content: prompt },
      ],
      ...extraBody,
    });

    const content = response.choices[0]?.message?.content?.trim();
    if (!content) {
      throw new Error('The language model returned an empty reply.');
    }
    return content;
  });
}

/**
 * Streamed chat completion. Once a chunk reached the caller the chain no
 * longer falls back: a second model would duplicate the partial reply.
 */
export function streamChat(prompt: string, onDelta: (chunk: string) => void): Promise<string> {
  return runModelChain('language', async (entry) => {
    const { client, model, extraBody } = chatRequest(entry);
    let output = '';
    try {
      const stream = await client.chat.completions.create({
        model,
        temperature: 0.6,
        stream: true,
        messages: [{ role: 'user', content: prompt }],
        ...extraBody,
      });

      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content ?? '';
        if (delta) {
          output += delta;
          onDelta(delta);
        }
      }
    } catch (error) {
      throw output ? new NoFallbackError(error) : error;
    }

    if (!output.trim()) {
      throw new Error('The language model returned an empty reply.');
    }
    return output.trim();
  });
}

// ---------------------------------------------------------------------------
// Tool-calling agent (tutor).
// ---------------------------------------------------------------------------

export interface AgentToolDefinition {
  name: string;
  description: string;
  /** JSON Schema object describing the tool's arguments. */
  parameters: Record<string, unknown>;
}

export interface AgentToolCall {
  id: string;
  name: string;
  arguments: string;
}

export type AgentMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;

interface AgentStreamResult {
  content: string;
  toolCalls: AgentToolCall[];
}

interface AgentStreamHandlers {
  onDelta: (chunk: string) => void;
  onThinking: (chunk: string) => void;
}

/**
 * Reasoning models stream their chain of thought on a separate field; the
 * OpenAI-compatible providers disagree on its name.
 */
function readReasoningDelta(delta: unknown): string {
  if (!delta || typeof delta !== 'object') {
    return '';
  }
  const record = delta as Record<string, unknown>;
  const value = record.reasoning_content ?? record.reasoning;
  return typeof value === 'string' ? value : '';
}

/**
 * One streamed agent turn. Tool calls are accumulated from streamed fragments
 * (providers split both arguments and occasionally the function name).
 * `emitted` flips once visible output or a tool call reached the caller.
 */
async function runAgentStream(
  entry: SettingsModelEntry,
  messages: AgentMessage[],
  tools: AgentToolDefinition[],
  handlers: AgentStreamHandlers,
  state: { emitted: boolean },
): Promise<AgentStreamResult> {
  const { client, model, extraBody } = chatRequest(entry);
  const stream = await client.chat.completions.create({
    model,
    temperature: 0.7,
    stream: true,
    messages,
    ...(tools.length > 0
      ? {
          tools: tools.map((tool) => ({ type: 'function' as const, function: tool })),
          tool_choice: 'auto' as const,
        }
      : {}),
    ...extraBody,
  });

  let content = '';
  const calls = new Map<number, AgentToolCall>();

  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta;
    if (!delta) {
      continue;
    }

    // Reasoning is transient activity, not output: the chain may still fall back.
    const reasoning = readReasoningDelta(delta);
    if (reasoning) {
      handlers.onThinking(reasoning);
    }

    if (delta.content) {
      state.emitted = true;
      content += delta.content;
      handlers.onDelta(delta.content);
    }

    for (const part of delta.tool_calls ?? []) {
      state.emitted = true;
      const index = part.index ?? calls.size;
      const current = calls.get(index) ?? { id: '', name: '', arguments: '' };
      if (part.id) {
        current.id = part.id;
      }
      if (part.function?.name) {
        // Some providers repeat the full name in every chunk; append only new fragments.
        const incoming = part.function.name;
        current.name = !current.name || incoming.startsWith(current.name) ? incoming : current.name + incoming;
      }
      if (part.function?.arguments) {
        current.arguments += part.function.arguments;
      }
      calls.set(index, current);
    }
  }

  const toolCalls = [...calls.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([index, call]) => ({
      id: call.id || `call_${index}_${Date.now()}`,
      name: call.name.trim(),
      arguments: call.arguments || '{}',
    }))
    .filter((call) => call.name !== '');

  return { content: content.trim(), toolCalls };
}

/**
 * Streamed agent chat with tool calling over the language-model chain. A
 * provider that rejects `tools` is retried once without them so the tutor
 * still answers.
 */
export function streamAgentCompletion(
  messages: AgentMessage[],
  tools: AgentToolDefinition[],
  handlers: AgentStreamHandlers,
): Promise<AgentStreamResult> {
  return runModelChain('language', async (entry) => {
    const state = { emitted: false };
    try {
      return await runAgentStream(entry, messages, tools, handlers, state);
    } catch (error) {
      if (state.emitted) {
        throw new NoFallbackError(error);
      }
      if (tools.length === 0) {
        throw error;
      }
    }

    try {
      return await runAgentStream(entry, messages, [], handlers, state);
    } catch (error) {
      throw state.emitted ? new NoFallbackError(error) : error;
    }
  });
}
