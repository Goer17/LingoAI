import type { LearningTask, ListeningEntry, ListeningGroup, MistakeEntry, QuizSession, SearchResult, VocabularyEntry } from '@/types/models';
interface ExampleImageState {
    url: string;
    loading: boolean;
    error: string;
}
export declare const useVocabularyStore: import("pinia").StoreDefinition<"vocabulary", Pick<{
    items: import("vue").Ref<{
        id: string;
        text: string;
        type: import("@/types/models").WordType;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        note: string;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        audioFile?: string | undefined;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
    }[], VocabularyEntry[] | {
        id: string;
        text: string;
        type: import("@/types/models").WordType;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        note: string;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        audioFile?: string | undefined;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
    }[]>;
    selectedId: import("vue").Ref<string, string>;
    selectedWord: import("vue").ComputedRef<{
        id: string;
        text: string;
        type: import("@/types/models").WordType;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        note: string;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        audioFile?: string | undefined;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
    } | null>;
    searchResult: import("vue").Ref<{
        text: string;
        type: import("@/types/models").WordType;
        found: boolean;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        notFoundMessage?: string | undefined;
    } | null, SearchResult | {
        text: string;
        type: import("@/types/models").WordType;
        found: boolean;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        notFoundMessage?: string | undefined;
    } | null>;
    loading: import("vue").Ref<boolean, boolean>;
    searching: import("vue").Ref<boolean, boolean>;
    savingWord: import("vue").Ref<boolean, boolean>;
    quizSession: import("vue").Ref<{
        id: string;
        createdAt: string;
        questionIds: string[];
        questions: {
            id: string;
            type: import("@/types/models").QuizType;
            word: string;
            sentence: string;
            maskedSentence?: string | undefined;
            answer: string;
            answerVariants?: string[] | undefined;
            candidates?: string[] | undefined;
            ttsText?: string | undefined;
            audioUrl?: string | undefined;
            imageUrl?: string | undefined;
            blanks?: {
                start: number;
                end: number;
                answer: string;
            }[] | undefined;
        }[];
        currentIndex: number;
        sourceType: import("@/types/models").QuizSourceType;
        answers: {
            questionId: string;
            response: string;
            isCorrect: boolean;
            reason?: string | undefined;
            corrected?: string | undefined;
        }[];
        completed: boolean;
        expressionTopicIds?: string[] | undefined;
    } | null, QuizSession | {
        id: string;
        createdAt: string;
        questionIds: string[];
        questions: {
            id: string;
            type: import("@/types/models").QuizType;
            word: string;
            sentence: string;
            maskedSentence?: string | undefined;
            answer: string;
            answerVariants?: string[] | undefined;
            candidates?: string[] | undefined;
            ttsText?: string | undefined;
            audioUrl?: string | undefined;
            imageUrl?: string | undefined;
            blanks?: {
                start: number;
                end: number;
                answer: string;
            }[] | undefined;
        }[];
        currentIndex: number;
        sourceType: import("@/types/models").QuizSourceType;
        answers: {
            questionId: string;
            response: string;
            isCorrect: boolean;
            reason?: string | undefined;
            corrected?: string | undefined;
        }[];
        completed: boolean;
        expressionTopicIds?: string[] | undefined;
    } | null>;
    tasks: import("vue").Ref<{
        id: string;
        type: import("@/types/models").LearningTaskType;
        status: import("@/types/models").LearningTaskStatus;
        createdAt: string;
        updatedAt: string;
        quizSessionId: string | null;
        questionCount: number;
        error: string | null;
        progress?: {
            total: number;
            done: number;
            label: string;
            detail?: string | undefined;
        } | null | undefined;
        groupId?: string | undefined;
        groupName?: string | undefined;
        dailyDate?: string | undefined;
        roundId?: string | undefined;
        scenario?: {
            topicId: string;
            topicTitle: string;
            setting: string;
            userRole: string;
            assistantRole: string;
            objectives: {
                id: string;
                description: string;
            }[];
        } | null | undefined;
    }[], LearningTask[] | {
        id: string;
        type: import("@/types/models").LearningTaskType;
        status: import("@/types/models").LearningTaskStatus;
        createdAt: string;
        updatedAt: string;
        quizSessionId: string | null;
        questionCount: number;
        error: string | null;
        progress?: {
            total: number;
            done: number;
            label: string;
            detail?: string | undefined;
        } | null | undefined;
        groupId?: string | undefined;
        groupName?: string | undefined;
        dailyDate?: string | undefined;
        roundId?: string | undefined;
        scenario?: {
            topicId: string;
            topicTitle: string;
            setting: string;
            userRole: string;
            assistantRole: string;
            objectives: {
                id: string;
                description: string;
            }[];
        } | null | undefined;
    }[]>;
    mistakes: import("vue").Ref<{
        id: string;
        createdAt: string;
        updatedAt: string;
        type: import("@/types/models").QuizType;
        word: string;
        sentence: string;
        answer: string;
        ttsText?: string | undefined;
        audioUrl?: string | undefined;
        imageUrl?: string | undefined;
        blanks?: {
            start: number;
            end: number;
            answer: string;
        }[] | undefined;
        source?: "quiz" | "expression" | undefined;
        chinese?: string | undefined;
        learnerAnswer?: string | undefined;
        corrected?: string | undefined;
        reason?: string | undefined;
    }[], MistakeEntry[] | {
        id: string;
        createdAt: string;
        updatedAt: string;
        type: import("@/types/models").QuizType;
        word: string;
        sentence: string;
        answer: string;
        ttsText?: string | undefined;
        audioUrl?: string | undefined;
        imageUrl?: string | undefined;
        blanks?: {
            start: number;
            end: number;
            answer: string;
        }[] | undefined;
        source?: "quiz" | "expression" | undefined;
        chinese?: string | undefined;
        learnerAnswer?: string | undefined;
        corrected?: string | undefined;
        reason?: string | undefined;
    }[]>;
    tasksLoading: import("vue").Ref<boolean, boolean>;
    listeningItems: import("vue").Ref<{
        id: string;
        sentence: string;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        audioFile?: string | undefined;
        note: string;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
        groupId: string;
    }[], ListeningEntry[] | {
        id: string;
        sentence: string;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        audioFile?: string | undefined;
        note: string;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
        groupId: string;
    }[]>;
    listeningLoading: import("vue").Ref<boolean, boolean>;
    selectedListeningId: import("vue").Ref<string, string>;
    selectedListening: import("vue").ComputedRef<{
        id: string;
        sentence: string;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        audioFile?: string | undefined;
        note: string;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
        groupId: string;
    } | null>;
    listeningGroups: import("vue").Ref<{
        id: string;
        name: string;
        createdAt: string;
        updatedAt: string;
    }[], ListeningGroup[] | {
        id: string;
        name: string;
        createdAt: string;
        updatedAt: string;
    }[]>;
    selectedListeningGroupId: import("vue").Ref<string, string>;
    fetchVocabulary: () => Promise<void>;
    selectWord: (id: string) => Promise<void>;
    searchWord: (query: string) => Promise<void>;
    saveWord: () => Promise<{
        created: boolean;
        entry: VocabularyEntry;
        pendingImages: string[];
    }>;
    updateNote: (note: string) => Promise<void>;
    sendChatMessage: (message: string) => Promise<string>;
    clearChatHistory: () => Promise<VocabularyEntry>;
    deleteWord: (id: string) => Promise<void>;
    generateQuiz: () => Promise<{
        id: string;
        createdAt: string;
        questionIds: string[];
        questions: {
            id: string;
            type: import("@/types/models").QuizType;
            word: string;
            sentence: string;
            maskedSentence?: string | undefined;
            answer: string;
            answerVariants?: string[] | undefined;
            candidates?: string[] | undefined;
            ttsText?: string | undefined;
            audioUrl?: string | undefined;
            imageUrl?: string | undefined;
            blanks?: {
                start: number;
                end: number;
                answer: string;
            }[] | undefined;
        }[];
        currentIndex: number;
        sourceType: import("@/types/models").QuizSourceType;
        answers: {
            questionId: string;
            response: string;
            isCorrect: boolean;
            reason?: string | undefined;
            corrected?: string | undefined;
        }[];
        completed: boolean;
        expressionTopicIds?: string[] | undefined;
    }>;
    fetchTasks: () => Promise<void>;
    createVocabularyTask: () => Promise<LearningTask>;
    createListeningTask: () => Promise<LearningTask>;
    createListeningTaskForGroup: (groupId: string) => Promise<LearningTask>;
    fetchListeningGroups: () => Promise<void>;
    createListeningGroup: (name: string) => Promise<{
        created: boolean;
        group: ListeningGroup;
    }>;
    deleteListeningGroup: (id: string) => Promise<void>;
    selectListeningGroup: (id: string) => void;
    ensureWordAudio: (id: string) => Promise<string>;
    ensureListeningAudio: (id: string) => Promise<string>;
    selectListening: (id: string) => void;
    updateListeningNote: (note: string) => Promise<void>;
    sendListeningChatMessage: (message: string) => Promise<string>;
    clearListeningChatHistory: () => Promise<ListeningEntry>;
    startTask: (taskId: string) => Promise<string>;
    clearTask: (taskId: string) => Promise<void>;
    retryTask: (taskId: string) => Promise<LearningTask>;
    startMistakeReview: () => Promise<string>;
    fetchListening: () => Promise<void>;
    addListeningSentence: (sentence: string) => Promise<{
        created: boolean;
        entry: ListeningEntry;
    }>;
    deleteListeningSentence: (id: string) => Promise<void>;
    loadQuiz: (id: string) => Promise<void>;
    setQuizSession: (session: QuizSession) => void;
    setQuizQuestionImage: (questionId: string, imageUrl: string) => void;
    saveWordNoteById: (id: string, note: string) => Promise<VocabularyEntry>;
    saveListeningNoteById: (id: string, note: string) => Promise<ListeningEntry>;
    updateListeningSentenceText: (text: string) => Promise<ListeningEntry>;
    submitQuizAnswer: (questionId: string, response: string) => Promise<{
        session: QuizSession;
        vocabulary?: VocabularyEntry[];
        listening?: ListeningEntry[];
    }>;
    exampleImageState: (example: string) => ExampleImageState;
    exampleImageUrl: (example: string) => string;
    isExampleImageLoading: (example: string) => boolean;
    exampleImageError: (example: string) => string;
    exampleImageLabel: (example: string) => "Generate image" | "Generating..." | "Image ready";
    exampleImageButtonTitle: (example: string) => "Generating..." | "Regenerate image" | "Generate an image for this sentence";
    generateExampleImage: (example: string, word?: string, force?: boolean) => Promise<void>;
    markExampleImagesLoading: (sentences: string[]) => void;
    checkExampleImage: (example: string) => Promise<string | null>;
    startExampleImagePolling: () => void;
}, "loading" | "selectedId" | "items" | "searchResult" | "searching" | "savingWord" | "quizSession" | "tasks" | "mistakes" | "tasksLoading" | "listeningItems" | "listeningLoading" | "selectedListeningId" | "listeningGroups" | "selectedListeningGroupId">, Pick<{
    items: import("vue").Ref<{
        id: string;
        text: string;
        type: import("@/types/models").WordType;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        note: string;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        audioFile?: string | undefined;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
    }[], VocabularyEntry[] | {
        id: string;
        text: string;
        type: import("@/types/models").WordType;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        note: string;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        audioFile?: string | undefined;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
    }[]>;
    selectedId: import("vue").Ref<string, string>;
    selectedWord: import("vue").ComputedRef<{
        id: string;
        text: string;
        type: import("@/types/models").WordType;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        note: string;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        audioFile?: string | undefined;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
    } | null>;
    searchResult: import("vue").Ref<{
        text: string;
        type: import("@/types/models").WordType;
        found: boolean;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        notFoundMessage?: string | undefined;
    } | null, SearchResult | {
        text: string;
        type: import("@/types/models").WordType;
        found: boolean;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        notFoundMessage?: string | undefined;
    } | null>;
    loading: import("vue").Ref<boolean, boolean>;
    searching: import("vue").Ref<boolean, boolean>;
    savingWord: import("vue").Ref<boolean, boolean>;
    quizSession: import("vue").Ref<{
        id: string;
        createdAt: string;
        questionIds: string[];
        questions: {
            id: string;
            type: import("@/types/models").QuizType;
            word: string;
            sentence: string;
            maskedSentence?: string | undefined;
            answer: string;
            answerVariants?: string[] | undefined;
            candidates?: string[] | undefined;
            ttsText?: string | undefined;
            audioUrl?: string | undefined;
            imageUrl?: string | undefined;
            blanks?: {
                start: number;
                end: number;
                answer: string;
            }[] | undefined;
        }[];
        currentIndex: number;
        sourceType: import("@/types/models").QuizSourceType;
        answers: {
            questionId: string;
            response: string;
            isCorrect: boolean;
            reason?: string | undefined;
            corrected?: string | undefined;
        }[];
        completed: boolean;
        expressionTopicIds?: string[] | undefined;
    } | null, QuizSession | {
        id: string;
        createdAt: string;
        questionIds: string[];
        questions: {
            id: string;
            type: import("@/types/models").QuizType;
            word: string;
            sentence: string;
            maskedSentence?: string | undefined;
            answer: string;
            answerVariants?: string[] | undefined;
            candidates?: string[] | undefined;
            ttsText?: string | undefined;
            audioUrl?: string | undefined;
            imageUrl?: string | undefined;
            blanks?: {
                start: number;
                end: number;
                answer: string;
            }[] | undefined;
        }[];
        currentIndex: number;
        sourceType: import("@/types/models").QuizSourceType;
        answers: {
            questionId: string;
            response: string;
            isCorrect: boolean;
            reason?: string | undefined;
            corrected?: string | undefined;
        }[];
        completed: boolean;
        expressionTopicIds?: string[] | undefined;
    } | null>;
    tasks: import("vue").Ref<{
        id: string;
        type: import("@/types/models").LearningTaskType;
        status: import("@/types/models").LearningTaskStatus;
        createdAt: string;
        updatedAt: string;
        quizSessionId: string | null;
        questionCount: number;
        error: string | null;
        progress?: {
            total: number;
            done: number;
            label: string;
            detail?: string | undefined;
        } | null | undefined;
        groupId?: string | undefined;
        groupName?: string | undefined;
        dailyDate?: string | undefined;
        roundId?: string | undefined;
        scenario?: {
            topicId: string;
            topicTitle: string;
            setting: string;
            userRole: string;
            assistantRole: string;
            objectives: {
                id: string;
                description: string;
            }[];
        } | null | undefined;
    }[], LearningTask[] | {
        id: string;
        type: import("@/types/models").LearningTaskType;
        status: import("@/types/models").LearningTaskStatus;
        createdAt: string;
        updatedAt: string;
        quizSessionId: string | null;
        questionCount: number;
        error: string | null;
        progress?: {
            total: number;
            done: number;
            label: string;
            detail?: string | undefined;
        } | null | undefined;
        groupId?: string | undefined;
        groupName?: string | undefined;
        dailyDate?: string | undefined;
        roundId?: string | undefined;
        scenario?: {
            topicId: string;
            topicTitle: string;
            setting: string;
            userRole: string;
            assistantRole: string;
            objectives: {
                id: string;
                description: string;
            }[];
        } | null | undefined;
    }[]>;
    mistakes: import("vue").Ref<{
        id: string;
        createdAt: string;
        updatedAt: string;
        type: import("@/types/models").QuizType;
        word: string;
        sentence: string;
        answer: string;
        ttsText?: string | undefined;
        audioUrl?: string | undefined;
        imageUrl?: string | undefined;
        blanks?: {
            start: number;
            end: number;
            answer: string;
        }[] | undefined;
        source?: "quiz" | "expression" | undefined;
        chinese?: string | undefined;
        learnerAnswer?: string | undefined;
        corrected?: string | undefined;
        reason?: string | undefined;
    }[], MistakeEntry[] | {
        id: string;
        createdAt: string;
        updatedAt: string;
        type: import("@/types/models").QuizType;
        word: string;
        sentence: string;
        answer: string;
        ttsText?: string | undefined;
        audioUrl?: string | undefined;
        imageUrl?: string | undefined;
        blanks?: {
            start: number;
            end: number;
            answer: string;
        }[] | undefined;
        source?: "quiz" | "expression" | undefined;
        chinese?: string | undefined;
        learnerAnswer?: string | undefined;
        corrected?: string | undefined;
        reason?: string | undefined;
    }[]>;
    tasksLoading: import("vue").Ref<boolean, boolean>;
    listeningItems: import("vue").Ref<{
        id: string;
        sentence: string;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        audioFile?: string | undefined;
        note: string;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
        groupId: string;
    }[], ListeningEntry[] | {
        id: string;
        sentence: string;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        audioFile?: string | undefined;
        note: string;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
        groupId: string;
    }[]>;
    listeningLoading: import("vue").Ref<boolean, boolean>;
    selectedListeningId: import("vue").Ref<string, string>;
    selectedListening: import("vue").ComputedRef<{
        id: string;
        sentence: string;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        audioFile?: string | undefined;
        note: string;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
        groupId: string;
    } | null>;
    listeningGroups: import("vue").Ref<{
        id: string;
        name: string;
        createdAt: string;
        updatedAt: string;
    }[], ListeningGroup[] | {
        id: string;
        name: string;
        createdAt: string;
        updatedAt: string;
    }[]>;
    selectedListeningGroupId: import("vue").Ref<string, string>;
    fetchVocabulary: () => Promise<void>;
    selectWord: (id: string) => Promise<void>;
    searchWord: (query: string) => Promise<void>;
    saveWord: () => Promise<{
        created: boolean;
        entry: VocabularyEntry;
        pendingImages: string[];
    }>;
    updateNote: (note: string) => Promise<void>;
    sendChatMessage: (message: string) => Promise<string>;
    clearChatHistory: () => Promise<VocabularyEntry>;
    deleteWord: (id: string) => Promise<void>;
    generateQuiz: () => Promise<{
        id: string;
        createdAt: string;
        questionIds: string[];
        questions: {
            id: string;
            type: import("@/types/models").QuizType;
            word: string;
            sentence: string;
            maskedSentence?: string | undefined;
            answer: string;
            answerVariants?: string[] | undefined;
            candidates?: string[] | undefined;
            ttsText?: string | undefined;
            audioUrl?: string | undefined;
            imageUrl?: string | undefined;
            blanks?: {
                start: number;
                end: number;
                answer: string;
            }[] | undefined;
        }[];
        currentIndex: number;
        sourceType: import("@/types/models").QuizSourceType;
        answers: {
            questionId: string;
            response: string;
            isCorrect: boolean;
            reason?: string | undefined;
            corrected?: string | undefined;
        }[];
        completed: boolean;
        expressionTopicIds?: string[] | undefined;
    }>;
    fetchTasks: () => Promise<void>;
    createVocabularyTask: () => Promise<LearningTask>;
    createListeningTask: () => Promise<LearningTask>;
    createListeningTaskForGroup: (groupId: string) => Promise<LearningTask>;
    fetchListeningGroups: () => Promise<void>;
    createListeningGroup: (name: string) => Promise<{
        created: boolean;
        group: ListeningGroup;
    }>;
    deleteListeningGroup: (id: string) => Promise<void>;
    selectListeningGroup: (id: string) => void;
    ensureWordAudio: (id: string) => Promise<string>;
    ensureListeningAudio: (id: string) => Promise<string>;
    selectListening: (id: string) => void;
    updateListeningNote: (note: string) => Promise<void>;
    sendListeningChatMessage: (message: string) => Promise<string>;
    clearListeningChatHistory: () => Promise<ListeningEntry>;
    startTask: (taskId: string) => Promise<string>;
    clearTask: (taskId: string) => Promise<void>;
    retryTask: (taskId: string) => Promise<LearningTask>;
    startMistakeReview: () => Promise<string>;
    fetchListening: () => Promise<void>;
    addListeningSentence: (sentence: string) => Promise<{
        created: boolean;
        entry: ListeningEntry;
    }>;
    deleteListeningSentence: (id: string) => Promise<void>;
    loadQuiz: (id: string) => Promise<void>;
    setQuizSession: (session: QuizSession) => void;
    setQuizQuestionImage: (questionId: string, imageUrl: string) => void;
    saveWordNoteById: (id: string, note: string) => Promise<VocabularyEntry>;
    saveListeningNoteById: (id: string, note: string) => Promise<ListeningEntry>;
    updateListeningSentenceText: (text: string) => Promise<ListeningEntry>;
    submitQuizAnswer: (questionId: string, response: string) => Promise<{
        session: QuizSession;
        vocabulary?: VocabularyEntry[];
        listening?: ListeningEntry[];
    }>;
    exampleImageState: (example: string) => ExampleImageState;
    exampleImageUrl: (example: string) => string;
    isExampleImageLoading: (example: string) => boolean;
    exampleImageError: (example: string) => string;
    exampleImageLabel: (example: string) => "Generate image" | "Generating..." | "Image ready";
    exampleImageButtonTitle: (example: string) => "Generating..." | "Regenerate image" | "Generate an image for this sentence";
    generateExampleImage: (example: string, word?: string, force?: boolean) => Promise<void>;
    markExampleImagesLoading: (sentences: string[]) => void;
    checkExampleImage: (example: string) => Promise<string | null>;
    startExampleImagePolling: () => void;
}, "selectedWord" | "selectedListening">, Pick<{
    items: import("vue").Ref<{
        id: string;
        text: string;
        type: import("@/types/models").WordType;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        note: string;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        audioFile?: string | undefined;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
    }[], VocabularyEntry[] | {
        id: string;
        text: string;
        type: import("@/types/models").WordType;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        note: string;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        audioFile?: string | undefined;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
    }[]>;
    selectedId: import("vue").Ref<string, string>;
    selectedWord: import("vue").ComputedRef<{
        id: string;
        text: string;
        type: import("@/types/models").WordType;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        note: string;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        audioFile?: string | undefined;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
    } | null>;
    searchResult: import("vue").Ref<{
        text: string;
        type: import("@/types/models").WordType;
        found: boolean;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        notFoundMessage?: string | undefined;
    } | null, SearchResult | {
        text: string;
        type: import("@/types/models").WordType;
        found: boolean;
        pronunciation: string;
        meanings: {
            partOfSpeech: string;
            englishMeaning: string;
            chineseMeaning: string;
            example: string;
            exampleTranslation: string;
        }[];
        derivatives: string[];
        ttsText: string;
        notFoundMessage?: string | undefined;
    } | null>;
    loading: import("vue").Ref<boolean, boolean>;
    searching: import("vue").Ref<boolean, boolean>;
    savingWord: import("vue").Ref<boolean, boolean>;
    quizSession: import("vue").Ref<{
        id: string;
        createdAt: string;
        questionIds: string[];
        questions: {
            id: string;
            type: import("@/types/models").QuizType;
            word: string;
            sentence: string;
            maskedSentence?: string | undefined;
            answer: string;
            answerVariants?: string[] | undefined;
            candidates?: string[] | undefined;
            ttsText?: string | undefined;
            audioUrl?: string | undefined;
            imageUrl?: string | undefined;
            blanks?: {
                start: number;
                end: number;
                answer: string;
            }[] | undefined;
        }[];
        currentIndex: number;
        sourceType: import("@/types/models").QuizSourceType;
        answers: {
            questionId: string;
            response: string;
            isCorrect: boolean;
            reason?: string | undefined;
            corrected?: string | undefined;
        }[];
        completed: boolean;
        expressionTopicIds?: string[] | undefined;
    } | null, QuizSession | {
        id: string;
        createdAt: string;
        questionIds: string[];
        questions: {
            id: string;
            type: import("@/types/models").QuizType;
            word: string;
            sentence: string;
            maskedSentence?: string | undefined;
            answer: string;
            answerVariants?: string[] | undefined;
            candidates?: string[] | undefined;
            ttsText?: string | undefined;
            audioUrl?: string | undefined;
            imageUrl?: string | undefined;
            blanks?: {
                start: number;
                end: number;
                answer: string;
            }[] | undefined;
        }[];
        currentIndex: number;
        sourceType: import("@/types/models").QuizSourceType;
        answers: {
            questionId: string;
            response: string;
            isCorrect: boolean;
            reason?: string | undefined;
            corrected?: string | undefined;
        }[];
        completed: boolean;
        expressionTopicIds?: string[] | undefined;
    } | null>;
    tasks: import("vue").Ref<{
        id: string;
        type: import("@/types/models").LearningTaskType;
        status: import("@/types/models").LearningTaskStatus;
        createdAt: string;
        updatedAt: string;
        quizSessionId: string | null;
        questionCount: number;
        error: string | null;
        progress?: {
            total: number;
            done: number;
            label: string;
            detail?: string | undefined;
        } | null | undefined;
        groupId?: string | undefined;
        groupName?: string | undefined;
        dailyDate?: string | undefined;
        roundId?: string | undefined;
        scenario?: {
            topicId: string;
            topicTitle: string;
            setting: string;
            userRole: string;
            assistantRole: string;
            objectives: {
                id: string;
                description: string;
            }[];
        } | null | undefined;
    }[], LearningTask[] | {
        id: string;
        type: import("@/types/models").LearningTaskType;
        status: import("@/types/models").LearningTaskStatus;
        createdAt: string;
        updatedAt: string;
        quizSessionId: string | null;
        questionCount: number;
        error: string | null;
        progress?: {
            total: number;
            done: number;
            label: string;
            detail?: string | undefined;
        } | null | undefined;
        groupId?: string | undefined;
        groupName?: string | undefined;
        dailyDate?: string | undefined;
        roundId?: string | undefined;
        scenario?: {
            topicId: string;
            topicTitle: string;
            setting: string;
            userRole: string;
            assistantRole: string;
            objectives: {
                id: string;
                description: string;
            }[];
        } | null | undefined;
    }[]>;
    mistakes: import("vue").Ref<{
        id: string;
        createdAt: string;
        updatedAt: string;
        type: import("@/types/models").QuizType;
        word: string;
        sentence: string;
        answer: string;
        ttsText?: string | undefined;
        audioUrl?: string | undefined;
        imageUrl?: string | undefined;
        blanks?: {
            start: number;
            end: number;
            answer: string;
        }[] | undefined;
        source?: "quiz" | "expression" | undefined;
        chinese?: string | undefined;
        learnerAnswer?: string | undefined;
        corrected?: string | undefined;
        reason?: string | undefined;
    }[], MistakeEntry[] | {
        id: string;
        createdAt: string;
        updatedAt: string;
        type: import("@/types/models").QuizType;
        word: string;
        sentence: string;
        answer: string;
        ttsText?: string | undefined;
        audioUrl?: string | undefined;
        imageUrl?: string | undefined;
        blanks?: {
            start: number;
            end: number;
            answer: string;
        }[] | undefined;
        source?: "quiz" | "expression" | undefined;
        chinese?: string | undefined;
        learnerAnswer?: string | undefined;
        corrected?: string | undefined;
        reason?: string | undefined;
    }[]>;
    tasksLoading: import("vue").Ref<boolean, boolean>;
    listeningItems: import("vue").Ref<{
        id: string;
        sentence: string;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        audioFile?: string | undefined;
        note: string;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
        groupId: string;
    }[], ListeningEntry[] | {
        id: string;
        sentence: string;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        audioFile?: string | undefined;
        note: string;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
        groupId: string;
    }[]>;
    listeningLoading: import("vue").Ref<boolean, boolean>;
    selectedListeningId: import("vue").Ref<string, string>;
    selectedListening: import("vue").ComputedRef<{
        id: string;
        sentence: string;
        familiarity: number;
        known?: boolean | undefined;
        createdAt: string;
        updatedAt: string;
        audioFile?: string | undefined;
        note: string;
        chatHistory: {
            id: string;
            role: "user" | "assistant";
            content: string;
            createdAt: string;
        }[];
        groupId: string;
    } | null>;
    listeningGroups: import("vue").Ref<{
        id: string;
        name: string;
        createdAt: string;
        updatedAt: string;
    }[], ListeningGroup[] | {
        id: string;
        name: string;
        createdAt: string;
        updatedAt: string;
    }[]>;
    selectedListeningGroupId: import("vue").Ref<string, string>;
    fetchVocabulary: () => Promise<void>;
    selectWord: (id: string) => Promise<void>;
    searchWord: (query: string) => Promise<void>;
    saveWord: () => Promise<{
        created: boolean;
        entry: VocabularyEntry;
        pendingImages: string[];
    }>;
    updateNote: (note: string) => Promise<void>;
    sendChatMessage: (message: string) => Promise<string>;
    clearChatHistory: () => Promise<VocabularyEntry>;
    deleteWord: (id: string) => Promise<void>;
    generateQuiz: () => Promise<{
        id: string;
        createdAt: string;
        questionIds: string[];
        questions: {
            id: string;
            type: import("@/types/models").QuizType;
            word: string;
            sentence: string;
            maskedSentence?: string | undefined;
            answer: string;
            answerVariants?: string[] | undefined;
            candidates?: string[] | undefined;
            ttsText?: string | undefined;
            audioUrl?: string | undefined;
            imageUrl?: string | undefined;
            blanks?: {
                start: number;
                end: number;
                answer: string;
            }[] | undefined;
        }[];
        currentIndex: number;
        sourceType: import("@/types/models").QuizSourceType;
        answers: {
            questionId: string;
            response: string;
            isCorrect: boolean;
            reason?: string | undefined;
            corrected?: string | undefined;
        }[];
        completed: boolean;
        expressionTopicIds?: string[] | undefined;
    }>;
    fetchTasks: () => Promise<void>;
    createVocabularyTask: () => Promise<LearningTask>;
    createListeningTask: () => Promise<LearningTask>;
    createListeningTaskForGroup: (groupId: string) => Promise<LearningTask>;
    fetchListeningGroups: () => Promise<void>;
    createListeningGroup: (name: string) => Promise<{
        created: boolean;
        group: ListeningGroup;
    }>;
    deleteListeningGroup: (id: string) => Promise<void>;
    selectListeningGroup: (id: string) => void;
    ensureWordAudio: (id: string) => Promise<string>;
    ensureListeningAudio: (id: string) => Promise<string>;
    selectListening: (id: string) => void;
    updateListeningNote: (note: string) => Promise<void>;
    sendListeningChatMessage: (message: string) => Promise<string>;
    clearListeningChatHistory: () => Promise<ListeningEntry>;
    startTask: (taskId: string) => Promise<string>;
    clearTask: (taskId: string) => Promise<void>;
    retryTask: (taskId: string) => Promise<LearningTask>;
    startMistakeReview: () => Promise<string>;
    fetchListening: () => Promise<void>;
    addListeningSentence: (sentence: string) => Promise<{
        created: boolean;
        entry: ListeningEntry;
    }>;
    deleteListeningSentence: (id: string) => Promise<void>;
    loadQuiz: (id: string) => Promise<void>;
    setQuizSession: (session: QuizSession) => void;
    setQuizQuestionImage: (questionId: string, imageUrl: string) => void;
    saveWordNoteById: (id: string, note: string) => Promise<VocabularyEntry>;
    saveListeningNoteById: (id: string, note: string) => Promise<ListeningEntry>;
    updateListeningSentenceText: (text: string) => Promise<ListeningEntry>;
    submitQuizAnswer: (questionId: string, response: string) => Promise<{
        session: QuizSession;
        vocabulary?: VocabularyEntry[];
        listening?: ListeningEntry[];
    }>;
    exampleImageState: (example: string) => ExampleImageState;
    exampleImageUrl: (example: string) => string;
    isExampleImageLoading: (example: string) => boolean;
    exampleImageError: (example: string) => string;
    exampleImageLabel: (example: string) => "Generate image" | "Generating..." | "Image ready";
    exampleImageButtonTitle: (example: string) => "Generating..." | "Regenerate image" | "Generate an image for this sentence";
    generateExampleImage: (example: string, word?: string, force?: boolean) => Promise<void>;
    markExampleImagesLoading: (sentences: string[]) => void;
    checkExampleImage: (example: string) => Promise<string | null>;
    startExampleImagePolling: () => void;
}, "fetchVocabulary" | "selectWord" | "searchWord" | "saveWord" | "updateNote" | "sendChatMessage" | "clearChatHistory" | "deleteWord" | "generateQuiz" | "fetchTasks" | "createVocabularyTask" | "createListeningTask" | "createListeningTaskForGroup" | "fetchListeningGroups" | "createListeningGroup" | "deleteListeningGroup" | "selectListeningGroup" | "ensureWordAudio" | "ensureListeningAudio" | "selectListening" | "updateListeningNote" | "sendListeningChatMessage" | "clearListeningChatHistory" | "startTask" | "clearTask" | "retryTask" | "startMistakeReview" | "fetchListening" | "addListeningSentence" | "deleteListeningSentence" | "loadQuiz" | "setQuizSession" | "setQuizQuestionImage" | "saveWordNoteById" | "saveListeningNoteById" | "updateListeningSentenceText" | "submitQuizAnswer" | "exampleImageState" | "exampleImageUrl" | "isExampleImageLoading" | "exampleImageError" | "exampleImageLabel" | "exampleImageButtonTitle" | "generateExampleImage" | "markExampleImagesLoading" | "checkExampleImage" | "startExampleImagePolling">>;
export {};
