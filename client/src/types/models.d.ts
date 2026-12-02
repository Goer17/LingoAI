export type WordType = 'word' | 'phrase';
export type QuizType = 'fill_blank' | 'listening' | 'translation';
export type LearningTaskType = 'vocabulary' | 'listening' | 'expression';
export type LearningTaskStatus = 'pending' | 'ready' | 'failed';
export type QuizSourceType = 'vocabulary_task' | 'listening_task' | 'mistake_review' | 'expression_task';
export interface Meaning {
    partOfSpeech: string;
    englishMeaning: string;
    chineseMeaning: string;
    example: string;
    exampleTranslation: string;
}
export interface ChatMessage {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    createdAt: string;
}
export interface VocabularyEntry {
    id: string;
    text: string;
    type: WordType;
    familiarity: number;
    /** Marked when familiarity exceeds the max: kept but never quizzed again,
     *  sorted to the end of the list. */
    known?: boolean;
    createdAt: string;
    updatedAt: string;
    note: string;
    pronunciation: string;
    meanings: Meaning[];
    derivatives: string[];
    ttsText: string;
    audioFile?: string;
    chatHistory: ChatMessage[];
}
export interface SearchResult {
    text: string;
    type: WordType;
    found: boolean;
    pronunciation: string;
    meanings: Meaning[];
    derivatives: string[];
    ttsText: string;
    notFoundMessage?: string;
}
export type SettingsModelCategoryKey = 'language' | 'audio' | 'image';
export interface SettingsModelEntry {
    id: string;
    baseUrl: string;
    apiKey: string;
    model: string;
    extraBody: string;
}
export interface SettingsModelCategory {
    entries: SettingsModelEntry[];
    /** Ordered ids of active entries — first in the array has the highest
     *  priority. Model calls try them in this order, falling back on failure. */
    activeIds: string[];
}
export interface SettingsForm {
    models: {
        language: SettingsModelCategory;
        audio: SettingsModelCategory;
        image: SettingsModelCategory;
    };
    autoImageGeneration?: boolean;
    quizMaxQuestions?: {
        vocabulary: number;
        listening: number;
    };
    autoDailyQuiz?: boolean;
    quizFeedbackSound?: boolean;
    /** Translation questions per Expression practice round (default 20). */
    expressionMaxQuestions?: number;
    updatedAt: string | null;
}
export interface QuizQuestion {
    id: string;
    type: QuizType;
    word: string;
    sentence: string;
    maskedSentence?: string;
    answer: string;
    answerVariants?: string[];
    candidates?: string[];
    ttsText?: string;
    audioUrl?: string;
    imageUrl?: string;
    blanks?: QuizBlank[];
}
export interface QuizBlank {
    start: number;
    end: number;
    answer: string;
}
export interface QuizSession {
    id: string;
    createdAt: string;
    questionIds: string[];
    questions: QuizQuestion[];
    currentIndex: number;
    sourceType: QuizSourceType;
    answers: Array<{
        questionId: string;
        response: string;
        isCorrect: boolean;
        /** Translation questions: the model's verdict text. */
        reason?: string;
        corrected?: string;
    }>;
    completed: boolean;
    /** Expression practice: the notes this session drills, for familiarity. */
    expressionTopicIds?: string[];
}
export interface TaskProgress {
    /** Number of questions in the current batch. 0 while still unknown (e.g. the AI is drafting the whole set). */
    total: number;
    /** Questions whose generation finished. */
    done: number;
    /** What the backend is doing right now, e.g. "Adding audio for question 3 of 10". */
    label: string;
    /** Content of the item being processed (word/sentence); may be truncated with "..." when long. */
    detail?: string;
}
export interface LearningTask {
    id: string;
    type: LearningTaskType;
    status: LearningTaskStatus;
    createdAt: string;
    updatedAt: string;
    quizSessionId: string | null;
    questionCount: number;
    error: string | null;
    /** Live generation progress, present only while the task is pending. */
    progress?: TaskProgress | null;
    /** When a listening task was generated from a specific group/topic. */
    groupId?: string;
    groupName?: string;
    /** Set on tasks created by the daily auto-quiz scheduler (YYYY-MM-DD). */
    dailyDate?: string;
    /** Expression practice: the generated round this task points at. */
    roundId?: string;
    scenario?: ScenarioData | null;
}
export interface MistakeEntry {
    id: string;
    createdAt: string;
    updatedAt: string;
    type: QuizType;
    word: string;
    sentence: string;
    answer: string;
    ttsText?: string;
    audioUrl?: string;
    imageUrl?: string;
    blanks?: QuizBlank[];
    /** Where the entry came from; translation drills are not quiz questions. */
    source?: 'quiz' | 'expression';
    /** Translation drills: the Chinese prompt and what the learner wrote. */
    chinese?: string;
    learnerAnswer?: string;
    corrected?: string;
    reason?: string;
}
export interface ListeningGroup {
    id: string;
    name: string;
    createdAt: string;
    updatedAt: string;
}
export interface ListeningEntry {
    id: string;
    sentence: string;
    familiarity: number;
    /** Marked when familiarity exceeds the max: kept but never quizzed again,
     *  sorted to the end of the list. */
    known?: boolean;
    createdAt: string;
    updatedAt: string;
    audioFile?: string;
    note: string;
    chatHistory: ChatMessage[];
    groupId: string;
}
export interface WritingKnowledgePoint {
    id: string;
    title: string;
    content: string;
    createdAt: string;
    updatedAt: string;
    chatHistory: ChatMessage[];
}
export type WritingTopicKind = 'grammar' | 'topic';
export interface ExpressionQuestion {
    id: string;
    chinese: string;
    reference: string;
    answer?: string;
    isCorrect?: boolean;
    reason?: string;
    corrected?: string;
}
export interface ExpressionRound {
    id: string;
    topicIds: string[];
    topicTitles: string[];
    topicKinds: Array<'grammar' | 'topic'>;
    source: 'manual' | 'daily' | 'mistake_review';
    createdAt: string;
    completedAt?: string;
    questions: ExpressionQuestion[];
    accuracy?: number;
    familiarityBefore?: number;
    familiarityAfter?: number;
    knownAfter?: boolean;
}
export interface WritingTopic {
    id: string;
    title: string;
    /** Grammar and topic notes live in one list; the Expression page splits on it. */
    kind: WritingTopicKind;
    /** One Markdown note per title. */
    note: string;
    createdAt: string;
    updatedAt: string;
    /** Legacy knowledge points, folded into `note`; kept for old payloads. */
    knowledgePoints: WritingKnowledgePoint[];
    /** 0-16 practice level. */
    familiarity: number;
    /** Set once familiarity passes 16: no longer picked for practice. */
    known?: boolean;
}
export interface ScenarioObjective {
    id: string;
    description: string;
}
export interface ScenarioData {
    topicId: string;
    topicTitle: string;
    setting: string;
    userRole: string;
    assistantRole: string;
    objectives: ScenarioObjective[];
}
export interface ScenarioSummary {
    overallAssessment: string;
    objectiveResults: Array<{
        objective: string;
        feedback: string;
    }>;
    expressionSuggestions: string[];
    encouragement: string;
}
export interface PolishResult {
    index: number;
    original: string;
    polished: string;
    isPerfect: boolean;
    explanation: string;
}
export interface TutorSession {
    id: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    messageCount: number;
    preview: string;
}
export type TutorMemoryKind = 'note' | 'preference' | 'goal' | 'progress';
export interface TutorMemory {
    id: string;
    kind: TutorMemoryKind;
    content: string;
    createdAt: string;
    updatedAt: string;
    sessionId?: string;
}
export interface TutorToolTrace {
    name: string;
    label: string;
    ok: boolean;
    summary?: string;
}
export interface TutorMessage {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    createdAt: string;
    toolCalls?: TutorToolTrace[];
}
export interface TutorSessionDetail {
    session: TutorSession;
    messages: TutorMessage[];
}
export interface ReadingCategory {
    id: string;
    name: string;
    position: number;
    createdAt: string;
    updatedAt: string;
    articleCount?: number;
}
export interface ReadingParagraph {
    index: number;
    text: string;
}
export type ReadingMarkKind = 'highlight' | 'underline';
export interface ReadingMark {
    id: string;
    articleId: string;
    kind: ReadingMarkKind;
    paragraphIndex: number;
    startOffset: number;
    endOffset: number;
    text: string;
    note: string;
    createdAt: string;
    updatedAt: string;
}
export interface ReadingCitation {
    markId: string;
    paragraphIndex: number;
    text: string;
    note?: string;
}
export interface ReadingChatMessage {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    createdAt: string;
    citations?: ReadingCitation[];
}
export interface ReadingArticle {
    id: string;
    categoryId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    sourceText: string;
    paragraphs: ReadingParagraph[];
    chatHistory: ReadingChatMessage[];
    segmentedBy: 'ai' | 'fallback';
    summary?: string;
}
/** Row shape returned by GET /reading/articles (no paragraph bodies). */
export interface ReadingArticleSummary {
    id: string;
    categoryId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    paragraphCount: number;
    markCount: number;
    summary?: string;
}
export interface ReadingArticleBundle {
    article: ReadingArticle;
    marks: ReadingMark[];
}
