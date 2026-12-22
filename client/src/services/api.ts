import { http, unwrap } from './http';
import { postStream, postTextStream } from './sse';
import type {
  FamiliarityChange,
  LearningTask,
  ListeningEntry,
  ListeningGroup,
  MistakeEntry,
  QuizAnswerResult,
  QuizSession,
  ReadingArticle,
  ReadingArticleBundle,
  ReadingArticleSummary,
  ReadingCategory,
  ReadingChatMessage,
  ReadingMark,
  ReadingMarkKind,
  SearchResult,
  SettingsForm,
  SettingsModelCategoryKey,
  TutorMessage,
  TutorSession,
  TutorSessionDetail,
  VocabularyEntry,
  WritingTopic,
  WritingTopicKind,
} from '@/types/models';

type Removed = { removed: boolean };
type AudioResult = { audioUrl: string; audioFile: string | null };
type ChatTurn = { role: 'user' | 'assistant'; content: string };
type ReadingChatState = { id: string; updatedAt: string; chatHistory: ReadingChatMessage[] };

const get = <T>(url: string, params?: Record<string, unknown>) => unwrap<T>(http.get(url, { params }));
const post = <T>(url: string, body?: unknown) => unwrap<T>(http.post(url, body));
const id = (value: string) => encodeURIComponent(value);

export const api = {
  login: (token: string) => post<{ token: string }>('/auth/login', { token }),

  // Settings
  getSettings: () => get<SettingsForm>('/settings'),
  saveSettings: (payload: Omit<SettingsForm, 'updatedAt'>) => post<SettingsForm>('/settings', payload),
  testModelEntry: (category: SettingsModelCategoryKey, entryId: string) => (
    post<{ ok: boolean; latencyMs: number; sample?: string; error?: string }>('/settings/test', { category, entryId })
  ),

  // Vocabulary
  getVocabulary: () => get<VocabularyEntry[]>('/vocabulary'),
  getWord: (wordId: string) => get<VocabularyEntry>(`/vocabulary/${id(wordId)}`),
  searchWord: (query: string) => post<SearchResult>('/vocabulary/search', { query }),
  suggestWords: (query: string, limit = 8) => get<{ suggestions: string[]; query: string }>('/vocabulary/suggest', { query, limit }),
  getCommonAudio: (word: string) => get<{ audioUrl: string | null }>('/vocabulary/common-audio', { word }),
  saveWord: (result: SearchResult) => (
    post<{ created: boolean; entry: VocabularyEntry; pendingImages: string[] }>('/vocabulary', { result })
  ),
  updateWordNote: (wordId: string, note: string) => post<VocabularyEntry>(`/vocabulary/${id(wordId)}/note`, { note }),
  deleteWord: (wordId: string) => post<Removed>(`/vocabulary/${id(wordId)}/delete`),
  wordAudio: (wordId: string, force = false) => post<AudioResult>(`/vocabulary/${id(wordId)}/audio`, { force }),
  streamWordChat: (wordId: string, message: string, onDelta: (chunk: string) => void) => (
    postTextStream(`/vocabulary/${id(wordId)}/chat/stream`, { message }, onDelta)
  ),
  clearWordChat: (wordId: string) => post<VocabularyEntry>(`/vocabulary/${id(wordId)}/chat/clear`),

  // Listening
  getListeningGroups: () => get<ListeningGroup[]>('/listening/groups'),
  createListeningGroup: (name: string) => post<{ created: boolean; group: ListeningGroup }>('/listening/groups', { name }),
  deleteListeningGroup: (groupId: string) => post<Removed>(`/listening/groups/${id(groupId)}/delete`),
  getListening: (groupId?: string) => get<ListeningEntry[]>('/listening', groupId ? { groupId } : undefined),
  addListeningSentence: (sentence: string, groupId?: string) => (
    post<{ created: boolean; entry: ListeningEntry }>('/listening', { sentence, groupId })
  ),
  deleteListeningSentence: (entryId: string) => post<Removed>(`/listening/${id(entryId)}/delete`),
  listeningAudio: (entryId: string, force = false) => post<AudioResult>(`/listening/${id(entryId)}/audio`, { force }),
  updateListeningNote: (entryId: string, note: string) => post<ListeningEntry>(`/listening/${id(entryId)}/note`, { note }),
  updateListeningSentence: (entryId: string, sentence: string) => (
    post<ListeningEntry>(`/listening/${id(entryId)}/sentence`, { sentence })
  ),
  streamListeningChat: (entryId: string, message: string, onDelta: (chunk: string) => void) => (
    postTextStream(`/listening/${id(entryId)}/chat/stream`, { message }, onDelta)
  ),
  clearListeningChat: (entryId: string) => post<ListeningEntry>(`/listening/${id(entryId)}/chat/clear`),

  // Generated media
  speech: (text: string, force = false) => post<{ audioUrl: string }>('/speech', { text, force }),
  lookupSentenceImage: (sentence: string) => post<{ imageUrl: string | null }>('/images/lookup', { sentence }),
  generateSentenceImage: (sentence: string, word?: string, force = false) => (
    post<{ imageUrl: string; source: 'exact' | 'fuzzy' | 'generated' }>('/images', { sentence, word, force })
  ),

  // Learning tasks
  getTasks: () => get<{ tasks: LearningTask[]; mistakes: MistakeEntry[] }>('/tasks'),
  createVocabularyTask: () => post<LearningTask>('/tasks/vocabulary'),
  createListeningTask: (groupId?: string) => post<LearningTask>('/tasks/listening', { groupId }),
  createExpressionTask: (topicId?: string) => post<LearningTask>('/tasks/expression', { topicId }),
  retryTask: (taskId: string) => post<LearningTask>(`/tasks/${id(taskId)}/retry`),
  deleteTask: (taskId: string) => post<Removed>(`/tasks/${id(taskId)}/delete`),
  startMistakeReview: () => post<{ sessionId: string }>('/tasks/mistakes/review'),

  // Quiz
  getQuiz: (sessionId: string) => get<QuizSession>(`/quiz/${id(sessionId)}`),
  submitQuizAnswer: (sessionId: string, questionId: string, response: string, blankAnswers?: string[]) => (
    post<QuizAnswerResult>(
      `/quiz/${id(sessionId)}/answer`,
      blankAnswers ? { questionId, response, blankAnswers } : { questionId, response },
    )
  ),
  appealQuizAnswer: (sessionId: string, questionId: string) => (
    post<{
      accepted: boolean;
      reason: string;
      session: QuizSession;
      updatedWord?: VocabularyEntry;
      updatedListening?: ListeningEntry;
      familiarityChange?: FamiliarityChange;
      vocabulary?: VocabularyEntry[];
      listening?: ListeningEntry[];
    }>(`/quiz/${id(sessionId)}/appeal`, { questionId })
  ),
  regenerateQuizQuestionImage: (sessionId: string, questionId: string) => (
    post<{ imageUrl: string; session: QuizSession }>(`/quiz/${id(sessionId)}/questions/${id(questionId)}/regenerate-image`)
  ),
  streamQuizQuestionChat: (sessionId: string, questionId: string, history: ChatTurn[], message: string, onDelta: (chunk: string) => void) => (
    postTextStream(`/quiz/${id(sessionId)}/questions/${id(questionId)}/chat/stream`, { history, message }, onDelta)
  ),

  // Expression notes
  getWritingTopics: () => get<WritingTopic[]>('/writing/topics'),
  addWritingTopic: (title: string, kind: WritingTopicKind = 'topic') => (
    post<{ created: boolean; topic: WritingTopic }>('/writing/topics', { title, kind })
  ),
  updateWritingTopicTitle: (topicId: string, title: string) => post<WritingTopic>(`/writing/topics/${id(topicId)}/title`, { title }),
  saveWritingTopicNote: (topicId: string, note: string) => post<WritingTopic>(`/writing/topics/${id(topicId)}/note`, { note }),
  deleteWritingTopic: (topicId: string) => post<Removed>(`/writing/topics/${id(topicId)}/delete`),
  uploadWritingImage: (file: File) => (
    unwrap<{ imageUrl: string }>(http.post('/writing/images', file, {
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
    }))
  ),

  // Tutor
  listTutorSessions: () => get<TutorSession[]>('/tutor/sessions'),
  createTutorSession: (title?: string) => post<TutorSession>('/tutor/sessions', title ? { title } : {}),
  getTutorSession: (sessionId: string) => get<TutorSessionDetail>(`/tutor/sessions/${id(sessionId)}`),
  deleteTutorSession: (sessionId: string) => post<Removed>(`/tutor/sessions/${id(sessionId)}/delete`),
  async streamTutorChat(
    sessionId: string,
    message: string,
    handlers: {
      onDelta: (chunk: string) => void;
      onThinking?: (event: { status: 'start' | 'done' | 'delta'; content?: string }) => void;
      onTool?: (event: { status: 'start' | 'done'; name: string; label: string; ok?: boolean; summary?: string }) => void;
    },
  ) {
    const done = await postStream(`/tutor/sessions/${id(sessionId)}/chat/stream`, { message }, (frame) => {
      const status = frame.status as 'start' | 'done' | 'delta' | undefined;
      if (frame.type === 'delta' && frame.content) {
        handlers.onDelta(frame.content);
      } else if (frame.type === 'thinking' && status) {
        handlers.onThinking?.({ status, ...(frame.content ? { content: frame.content } : {}) });
      } else if (frame.type === 'tool' && (status === 'start' || status === 'done') && frame.name && frame.label) {
        handlers.onTool?.({
          status,
          name: String(frame.name),
          label: String(frame.label),
          ok: frame.ok as boolean | undefined,
          summary: frame.summary as string | undefined,
        });
      }
    });
    return done as unknown as { message: TutorMessage; session: TutorSession };
  },

  // Reading
  listReadingCategories: () => get<ReadingCategory[]>('/reading/categories'),
  createReadingCategory: (name: string) => post<ReadingCategory>('/reading/categories', { name }),
  deleteReadingCategory: (categoryId: string) => post<Removed>(`/reading/categories/${id(categoryId)}/delete`),
  listReadingArticles: (categoryId?: string) => (
    get<ReadingArticleSummary[]>('/reading/articles', categoryId ? { categoryId } : undefined)
  ),
  createReadingArticle: (payload: { categoryId?: string; title: string; content: string }) => (
    post<ReadingArticle>('/reading/articles', { ...payload, categoryId: payload.categoryId || undefined })
  ),
  getReadingArticle: (articleId: string) => get<ReadingArticleBundle>(`/reading/articles/${id(articleId)}`),
  resegmentReadingArticle: (articleId: string) => post<ReadingArticle>(`/reading/articles/${id(articleId)}/resegment`),
  deleteReadingArticle: (articleId: string) => post<Removed>(`/reading/articles/${id(articleId)}/delete`),
  addReadingMark: (
    articleId: string,
    payload: { kind: ReadingMarkKind; paragraphIndex: number; startOffset: number; endOffset: number },
  ) => post<ReadingMark>(`/reading/articles/${id(articleId)}/marks`, payload),
  updateReadingMarkNote: (markId: string, note: string) => post<ReadingMark>(`/reading/marks/${id(markId)}/note`, { note }),
  deleteReadingMark: (markId: string) => post<Removed>(`/reading/marks/${id(markId)}/delete`),
  clearReadingChat: (articleId: string) => post<ReadingChatState>(`/reading/articles/${id(articleId)}/chat/clear`),
  async streamReadingChat(articleId: string, message: string, citations: string[], onDelta: (chunk: string) => void) {
    const done = await postTextStream(
      `/reading/articles/${id(articleId)}/chat/stream`,
      { message, citations: citations.map((markId) => ({ markId })) },
      onDelta,
    );
    return (done.article ?? null) as ReadingChatState | null;
  },
};
