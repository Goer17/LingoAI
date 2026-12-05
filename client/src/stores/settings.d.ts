export declare const useSettingsStore: import("pinia").StoreDefinition<"settings", Pick<{
    form: {
        models: {
            language: {
                entries: {
                    id: string;
                    baseUrl: string;
                    apiKey: string;
                    model: string;
                    extraBody: string;
                }[];
                activeIds: string[];
            };
            audio: {
                entries: {
                    id: string;
                    baseUrl: string;
                    apiKey: string;
                    model: string;
                    extraBody: string;
                }[];
                activeIds: string[];
            };
            image: {
                entries: {
                    id: string;
                    baseUrl: string;
                    apiKey: string;
                    model: string;
                    extraBody: string;
                }[];
                activeIds: string[];
            };
        };
        autoImageGeneration?: boolean | undefined;
        quizMaxQuestions?: {
            vocabulary: number;
            listening: number;
        } | undefined;
        autoDailyQuiz?: boolean | undefined;
        quizFeedbackSound?: boolean | undefined;
        expressionMaxQuestions?: number | undefined;
        updatedAt: string | null;
    };
    loading: import("vue").Ref<boolean, boolean>;
    saving: import("vue").Ref<boolean, boolean>;
    loaded: import("vue").Ref<boolean, boolean>;
    fetchSettings: () => Promise<void>;
    saveSettings: () => Promise<void>;
}, "form" | "loading" | "saving" | "loaded">, Pick<{
    form: {
        models: {
            language: {
                entries: {
                    id: string;
                    baseUrl: string;
                    apiKey: string;
                    model: string;
                    extraBody: string;
                }[];
                activeIds: string[];
            };
            audio: {
                entries: {
                    id: string;
                    baseUrl: string;
                    apiKey: string;
                    model: string;
                    extraBody: string;
                }[];
                activeIds: string[];
            };
            image: {
                entries: {
                    id: string;
                    baseUrl: string;
                    apiKey: string;
                    model: string;
                    extraBody: string;
                }[];
                activeIds: string[];
            };
        };
        autoImageGeneration?: boolean | undefined;
        quizMaxQuestions?: {
            vocabulary: number;
            listening: number;
        } | undefined;
        autoDailyQuiz?: boolean | undefined;
        quizFeedbackSound?: boolean | undefined;
        expressionMaxQuestions?: number | undefined;
        updatedAt: string | null;
    };
    loading: import("vue").Ref<boolean, boolean>;
    saving: import("vue").Ref<boolean, boolean>;
    loaded: import("vue").Ref<boolean, boolean>;
    fetchSettings: () => Promise<void>;
    saveSettings: () => Promise<void>;
}, never>, Pick<{
    form: {
        models: {
            language: {
                entries: {
                    id: string;
                    baseUrl: string;
                    apiKey: string;
                    model: string;
                    extraBody: string;
                }[];
                activeIds: string[];
            };
            audio: {
                entries: {
                    id: string;
                    baseUrl: string;
                    apiKey: string;
                    model: string;
                    extraBody: string;
                }[];
                activeIds: string[];
            };
            image: {
                entries: {
                    id: string;
                    baseUrl: string;
                    apiKey: string;
                    model: string;
                    extraBody: string;
                }[];
                activeIds: string[];
            };
        };
        autoImageGeneration?: boolean | undefined;
        quizMaxQuestions?: {
            vocabulary: number;
            listening: number;
        } | undefined;
        autoDailyQuiz?: boolean | undefined;
        quizFeedbackSound?: boolean | undefined;
        expressionMaxQuestions?: number | undefined;
        updatedAt: string | null;
    };
    loading: import("vue").Ref<boolean, boolean>;
    saving: import("vue").Ref<boolean, boolean>;
    loaded: import("vue").Ref<boolean, boolean>;
    fetchSettings: () => Promise<void>;
    saveSettings: () => Promise<void>;
}, "fetchSettings" | "saveSettings">>;
