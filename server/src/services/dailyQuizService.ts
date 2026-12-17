import { metaRepository } from '../db/repositories.js';
import type { LearningTask, ListeningGroup } from '../types/models.js';
import { errorMessage } from '../utils/http.js';
import { localDate } from '../utils/text.js';
import { pickDailyPracticeTopics, startExpressionTask } from './expressionPracticeService.js';
import { DEFAULT_GROUP_NAME, listListeningEntries, listListeningGroups } from './listeningService.js';
import { startListeningTask, startVocabularyTask } from './quizGenerationService.js';
import { getSettings } from './settingsService.js';
import { listLearningTasks } from './taskService.js';

/**
 * Daily auto-quiz (`autoDailyQuiz` setting). Every day at 06:00 server-local
 * time it creates:
 *   1. one vocabulary quiz,
 *   2. one combined listening quiz — `Default` topic plus the topic with the
 *      lowest average familiarity (keeping each topic's question quota),
 *   3. one expression round from the weakest grammar + topic notes.
 * A slot is skipped while yesterday's task of that slot is still waiting
 * (finished tasks are deleted). The last run date lives in `app_meta`, so a
 * restart inside the window does not fire twice.
 */

const LAST_RUN_KEY = 'dailyQuizLastRunDate';
const RUN_HOUR = 6;
/** Window after RUN_HOUR in which a (re)started server still fires. */
const RUN_MINUTES = 5;
const PROBE_INTERVAL_MS = 30_000;

function log(message: string) {
  console.log(`[daily-quiz] ${message}`);
}

function attempt(label: string, launch: () => unknown) {
  try {
    launch();
  } catch (error) {
    log(`${label} skipped: ${errorMessage(error, 'failed to launch')}`);
  }
}

function previousDay(today: string) {
  const [year, month, day] = today.split('-').map(Number);
  return localDate(new Date(year, month - 1, day - 1));
}

/** The topic (other than `excludeId`) with the lowest average familiarity of its active sentences. */
function weakestTopic(excludeId?: string): ListeningGroup | null {
  let best: { group: ListeningGroup; average: number } | null = null;
  for (const group of listListeningGroups()) {
    const active = listListeningEntries(group.id).filter((entry) => !entry.known);
    if (group.id === excludeId || active.length === 0) {
      continue;
    }
    const average = active.reduce((sum, entry) => sum + entry.familiarity, 0) / active.length;
    if (!best || average < best.average) {
      best = { group, average };
    }
  }
  return best?.group ?? null;
}

function pickDailyListeningTopics(): ListeningGroup[] {
  const defaultGroup = listListeningGroups().find((group) => group.name === DEFAULT_GROUP_NAME) ?? null;
  const topics: ListeningGroup[] = [];
  if (defaultGroup && listListeningEntries(defaultGroup.id).some((entry) => !entry.known)) {
    topics.push(defaultGroup);
  }
  const weakest = weakestTopic(defaultGroup?.id);
  if (weakest) {
    topics.push(weakest);
  }
  return topics;
}

function runDailyTasks(today: string, leftovers: LearningTask[]) {
  const meta = { dailyDate: today };
  const open = leftovers.filter((task) => task.status !== 'failed');

  if (open.some((task) => task.type === 'vocabulary')) {
    log('vocabulary: yesterday\'s quiz is still open, keeping it');
  } else {
    attempt('vocabulary', () => startVocabularyTask({ meta }));
  }

  if (open.some((task) => task.type === 'listening')) {
    log('listening: yesterday\'s quiz is still open, keeping it');
  } else {
    const topics = pickDailyListeningTopics();
    if (topics.length > 0) {
      const label = topics.map((group) => group.name).join(' + ');
      attempt(`listening (${label})`, () => startListeningTask({ groups: topics, meta }));
    } else {
      log('listening: no active sentences, skipping');
    }
  }

  if (open.some((task) => task.type === 'expression')) {
    log('expression: yesterday\'s round is still open, keeping it');
  } else if (pickDailyPracticeTopics().length > 0) {
    attempt('expression', () => startExpressionTask({ meta }));
  } else {
    log('expression: every note is already familiar, skipping');
  }
}

function runIfDue() {
  const now = new Date();
  if (!getSettings().autoDailyQuiz || now.getHours() !== RUN_HOUR || now.getMinutes() >= RUN_MINUTES) {
    return;
  }

  const today = localDate(now);
  if (metaRepository.get(LAST_RUN_KEY) === today) {
    return;
  }

  metaRepository.set(LAST_RUN_KEY, today);
  log(`${now.toISOString()} starting daily tasks`);
  const yesterday = previousDay(today);
  runDailyTasks(today, listLearningTasks().filter((task) => task.dailyDate === yesterday));
}

export function startDailyQuizScheduler() {
  const probe = () => {
    try {
      runIfDue();
    } catch (error) {
      console.error('[daily-quiz] scheduler check failed:', errorMessage(error, String(error)));
    }
  };
  probe();
  setInterval(probe, PROBE_INTERVAL_MS);
}
