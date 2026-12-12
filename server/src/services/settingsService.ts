import { settingsRepository } from '../db/repositories.js';
import type { ModelCategory, Settings, SettingsModelCategory, SettingsModelEntry } from '../types/models.js';

const REDACTED_API_KEY = '********';
const MODEL_CATEGORIES: ModelCategory[] = ['language', 'audio', 'image'];

function clampCount(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(50, Math.max(1, Math.round(value)));
}

/** Keep only well-formed entries and active ids that still point at one. */
function normalizeCategory(raw: Partial<SettingsModelCategory> | undefined): SettingsModelCategory {
  const entries = Array.isArray(raw?.entries) ? raw.entries : [];
  const knownIds = new Set(entries.map((entry) => entry.id));
  const activeIds = [...new Set((raw?.activeIds ?? []).filter((id) => knownIds.has(id)))];
  return {
    entries: entries.map((entry) => ({ ...entry, extraBody: entry.extraBody ?? '' })),
    activeIds,
  };
}

function mapCategories(map: (category: ModelCategory) => SettingsModelCategory): Settings['models'] {
  return Object.fromEntries(MODEL_CATEGORIES.map((category) => [category, map(category)])) as Settings['models'];
}

export function getSettings(): Settings {
  const stored = settingsRepository.get() ?? {};
  return {
    models: mapCategories((category) => normalizeCategory(stored.models?.[category])),
    autoImageGeneration: stored.autoImageGeneration ?? false,
    quizMaxQuestions: {
      vocabulary: clampCount(stored.quizMaxQuestions?.vocabulary, 10),
      listening: clampCount(stored.quizMaxQuestions?.listening, 10),
    },
    autoDailyQuiz: stored.autoDailyQuiz ?? false,
    quizFeedbackSound: stored.quizFeedbackSound ?? true,
    expressionMaxQuestions: clampCount(stored.expressionMaxQuestions, 20),
    updatedAt: stored.updatedAt ?? null,
  };
}

/** Settings for the client: API keys are replaced by a placeholder. */
export function getRedactedSettings(): Settings {
  const settings = getSettings();
  return {
    ...settings,
    models: mapCategories((category) => ({
      ...settings.models[category],
      entries: settings.models[category].entries.map((entry) => ({
        ...entry,
        apiKey: entry.apiKey ? REDACTED_API_KEY : '',
      })),
    })),
  };
}

type SettingsInput = Omit<Settings, 'updatedAt'>;

export function saveSettings(incoming: SettingsInput) {
  const current = getSettings();
  const models = mapCategories((category) => {
    // The client only ever sees redacted keys: keep the stored key when the
    // placeholder comes back unchanged.
    const storedById = new Map(current.models[category].entries.map((entry) => [entry.id, entry]));
    return normalizeCategory({
      activeIds: incoming.models[category].activeIds,
      entries: incoming.models[category].entries.map((entry) => ({
        id: entry.id,
        baseUrl: entry.baseUrl,
        apiKey: entry.apiKey === REDACTED_API_KEY ? storedById.get(entry.id)?.apiKey ?? '' : entry.apiKey,
        model: entry.model,
        extraBody: entry.extraBody ?? '',
      })),
    });
  });

  settingsRepository.save({
    ...incoming,
    models,
    quizMaxQuestions: {
      vocabulary: clampCount(incoming.quizMaxQuestions.vocabulary, 10),
      listening: clampCount(incoming.quizMaxQuestions.listening, 10),
    },
    expressionMaxQuestions: clampCount(incoming.expressionMaxQuestions, 20),
    updatedAt: new Date().toISOString(),
  });
  return getRedactedSettings();
}

/** Stored (unredacted) entry by id, for the Settings "Test" button. */
export function findModelEntry(category: ModelCategory, id: string): SettingsModelEntry | null {
  return getSettings().models[category].entries.find((entry) => entry.id === id) ?? null;
}

/**
 * Configured active entries of a category in priority order (best first).
 * Model calls try them in order and fall back to the next one on failure.
 */
export function getActiveModelEntries(category: ModelCategory): SettingsModelEntry[] {
  const group = getSettings().models[category];
  const byId = new Map(group.entries.map((entry) => [entry.id, entry]));
  return group.activeIds
    .map((id) => byId.get(id))
    .filter((entry): entry is SettingsModelEntry => Boolean(entry?.baseUrl && entry.apiKey && entry.model));
}
