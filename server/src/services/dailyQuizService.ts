import { metaRepository } from '../db/repositories.js';
import { listListeningEntries, listListeningGroups } from './listeningService.js';
import { getSettings } from './settingsService.js';
import { createLearningTask, listLearningTasks } from './taskService.js';
import { processListeningTask, processVocabularyTask } from '../routes/vocabulary.js';
import { pickPracticeTopic, runPracticeTask } from './expressionPracticeService.js';
import type { LearningTask, WritingTopic } from '../types/models.js';
import type { ListeningGroup } from '../types/models.js';

/**
 * Daily auto-quiz scheduler.
 *
 * When the `autoDailyQuiz` setting is on, the app creates every day at 06:00
 * server-local time:
 *   1. one vocabulary quiz,
 *   2. two listening quizzes — first from the fixed `Default` topic, then from
 *      the topic with the lowest average familiarity (excluding `Default`), and
 *   3. one expression round built from the lowest-familiarity grammar and topic
 *      notes.
 * Runs as a light interval probe so no cron dependency is needed, and the last
 * successful run date is persisted in `app_meta` so a restart at 06:05 does not
 * fire twice.
 *
 */
const DEFAULT_GROUP_NAME = 'Default';
export function startDailyQuizScheduler(): void {
  const runIfDue = () => {
    try {
      checkDue();
    } catch (error) {
      console.error('[daily-quiz] scheduler check failed:', error instanceof Error ? error.message : error);
    }
  };

  // 30s probe: cheap, and tolerates the server starting slightly after 06:00.
  runIfDue();
  setInterval(runIfDue, 30_000);
}

const LAST_RUN_KEY = 'dailyQuizLastRunDate';
const RUN_HOUR = 6;
// 5-minute window so a restart at 06:02 still fires; the meta key dedupes.
const RUN_MINUTES = 5;

function previousDayLocal(dateString: string): string {
  const [year, month, day] = dateString.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() - 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * Slots for one daily run. Each slot is generated only when the previous day's
 * task of that slot is gone (completed tasks are deleted, so a leftover task
 * means it is still waiting to be done).
 */
export interface DailySlotPlan {
  vocabulary: boolean;
  listeningDefault: boolean;
  listeningLowest: boolean;
  expression: boolean;
}

/** Which of yesterday's daily tasks are still waiting. */
export function planDailySlots(previousTasks: LearningTask[]): DailySlotPlan {
  const unfinished = previousTasks.filter((task) => task.status !== 'failed');

  const vocabularyDone = !unfinished.some((task) => task.type === 'vocabulary');
  const expressionDone = !unfinished.some((task) => task.type === 'expression');

  const listening = unfinished.filter((task) => task.type === 'listening');
  // Two listening slots per day: the fixed Default topic and the weakest topic.
  const defaultTopicId = listListeningGroups().find((group) => group.name === DEFAULT_GROUP_NAME)?.id;
  const defaultUnfinished = listening.some((task) => task.groupId === defaultTopicId);

  return {
    vocabulary: vocabularyDone,
    listeningDefault: !defaultUnfinished,
    listeningLowest: listening.length < 2,
    expression: expressionDone,
  };
}

function todayLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function checkDue(): void {
  const settings = getSettings();
  if (!settings.autoDailyQuiz) {
    return;
  }

  const now = new Date();
  if (now.getHours() !== RUN_HOUR || now.getMinutes() >= RUN_MINUTES) {
    return;
  }

  const today = todayLocal();
  if (metaRepository.get(LAST_RUN_KEY) === today) {
    return;
  }

  const previous = previousDayLocal(today);
  const unfinished = listLearningTasks().filter((task) => task.dailyDate === previous);
  const plan = planDailySlots(unfinished);

  metaRepository.set(LAST_RUN_KEY, today);
  console.log(
    `[daily-quiz] ${now.toISOString()} starting daily quiz generation `
    + `(slots: ${Object.entries(plan).filter(([, open]) => open).map(([slot]) => slot).join(', ') || 'none'})`,
  );
  runDailyQuizzes(today, plan);
}

/** Active (not yet known) sentences in a topic. */
function activeListeningEntries(groupId: string) {
  return listListeningEntries(groupId).filter((entry) => !entry.known);
}

/**
 * Pick the topic with the lowest average familiarity across its active
 * sentences. Topics with no active sentences (or in `excludeGroupIds`) are
 * ignored; returns null when nothing is eligible.
 */
function pickLowestFamiliarityGroup(excludeGroupIds: Set<string>): ListeningGroup | null {
  let best: { group: ListeningGroup; average: number } | null = null;

  for (const group of listListeningGroups()) {
    if (excludeGroupIds.has(group.id)) {
      continue;
    }

    const active = activeListeningEntries(group.id);
    if (active.length === 0) {
      continue;
    }

    const average = active.reduce((sum, entry) => sum + entry.familiarity, 0) / active.length;
    if (!best || average < best.average) {
      best = { group, average };
    }
  }

  return best?.group ?? null;
}

/** Launch one listening quiz for a topic, or the whole pool when omitted. */
function launchListeningQuiz(dailyDate: string, group?: ListeningGroup): void {
  const limits = settingsQuestionLimits();

  try {
    if (group) {
      if (activeListeningEntries(group.id).length === 0) {
        console.log(`[daily-quiz] listening topic "${group.name}" has no active sentences, skipping`);
        return;
      }
      console.log(`[daily-quiz] listening quiz -> topic "${group.name}" (${group.id})`);
      const task = createLearningTask('listening', { groupId: group.id, groupName: group.name, dailyDate });
      void processListeningTask(task.id, group.id, limits.listening);
      return;
    }

    console.log('[daily-quiz] listening quiz -> whole pool');
    const task = createLearningTask('listening', { dailyDate });
    void processListeningTask(task.id, undefined, limits.listening);
  } catch (error) {
    console.error('[daily-quiz] listening task failed to launch:', error instanceof Error ? error.message : error);
  }
}

/**
 * Expression practice: one round built from the lowest-familiarity grammar and
 * topic notes, so the daily drill always targets the weakest material.
 */
function launchExpressionRound(dailyDate: string): void {
  const picks: WritingTopic[] = ['grammar', 'topic']
    .map((kind) => pickPracticeTopic(kind as 'grammar' | 'topic'))
    .filter((topic): topic is WritingTopic => Boolean(topic));

  if (picks.length === 0) {
    console.log('[daily-quiz] expression: every note is already familiar, skipping');
    return;
  }

  console.log(`[daily-quiz] expression practice -> ${picks.map((topic) => `"${topic.title}"`).join(' + ')}`);
  const task = createLearningTask('expression', { dailyDate });
  void runPracticeTask(task.id, picks.map((topic) => topic.id), 'daily');
}

function runDailyQuizzes(dailyDate: string, plan: DailySlotPlan = {
  vocabulary: true,
  listeningDefault: true,
  listeningLowest: true,
  expression: true,
}): void {
  const limits = settingsQuestionLimits();

  // 1. Vocabulary: skip while yesterday's quiz is still waiting to be done.
  if (plan.vocabulary) {
    try {
      const task = createLearningTask('vocabulary', { dailyDate });
      void processVocabularyTask(task.id, limits.vocabulary);
    } catch (error) {
      console.error('[daily-quiz] vocabulary task failed to launch:', error instanceof Error ? error.message : error);
    }
  } else {
    console.log('[daily-quiz] vocabulary: yesterday\'s quiz is still open, keeping it');
  }

  // 2. Listening: always start with the fixed Default topic.
  const defaultGroup = listListeningGroups().find((group) => group.name === DEFAULT_GROUP_NAME) ?? null;
  if (!plan.listeningDefault) {
    console.log('[daily-quiz] listening (Default): yesterday\'s quiz is still open, keeping it');
  } else if (defaultGroup) {
    launchListeningQuiz(dailyDate, defaultGroup);
  } else {
    console.log('[daily-quiz] no Default listening topic found, using whole pool');
    launchListeningQuiz(dailyDate);
  }

  // 3. Listening: the topic with the lowest average familiarity, excluding Default.
  if (!plan.listeningLowest) {
    console.log('[daily-quiz] listening (weakest topic): both of yesterday\'s quizzes still open');
  } else {
    const excludeGroupIds = new Set<string>(defaultGroup ? [defaultGroup.id] : []);
    const lowestGroup = pickLowestFamiliarityGroup(excludeGroupIds);
    if (lowestGroup) {
      launchListeningQuiz(dailyDate, lowestGroup);
    } else {
      console.log('[daily-quiz] no other listening topic with active sentences, second quiz skipped');
    }
  }

  // 4. Expression: one translation round from the weakest grammar + topic notes.
  if (plan.expression) {
    try {
      launchExpressionRound(dailyDate);
    } catch (error) {
      console.error('[daily-quiz] expression task failed to launch:', error instanceof Error ? error.message : error);
    }
  } else {
    console.log('[daily-quiz] expression: yesterday\'s round is still open, keeping it');
  }
}

function settingsQuestionLimits(): { vocabulary: number; listening: number } {
  const limits = getSettings().quizMaxQuestions;
  return {
    vocabulary: limits?.vocabulary ?? 10,
    listening: limits?.listening ?? 10,
  };
}