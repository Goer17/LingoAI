import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import QuizCard from '@/components/QuizCard.vue';
import QuizChatBox from '@/components/QuizChatBox.vue';
import SentenceDetailPanel from '@/components/SentenceDetailPanel.vue';
import WordDetailPanel from '@/components/WordDetailPanel.vue';
import { api } from '@/services/api';
import { useSettingsStore } from '@/stores/settings';
import { useVocabularyStore } from '@/stores/vocabulary';
import { buildMediaUrl, clearCachedMediaUrl, getStoredMediaAudioUrl } from '@/utils/audioCache';
import { playFeedbackSound, unlockFeedbackSound } from '@/utils/feedbackSound';
function normalizeWord(value) {
    return value.trim().replace(/\s+/g, ' ').toLowerCase();
}
const route = useRoute();
const store = useVocabularyStore();
const settingsStore = useSettingsStore();
/** Answer cues can be switched off on the Settings page (default on). */
const soundEnabled = computed(() => settingsStore.form.quizFeedbackSound !== false);
function playCue(cue) {
    if (soundEnabled.value) {
        playFeedbackSound(cue);
    }
}
const answer = ref('');
const error = ref('');
const submitting = ref(false);
const feedback = ref('');
const feedbackIsCorrect = ref(false);
const awaitingNext = ref(false);
const frozenQuestion = ref(null);
const submittedAnswer = ref('');
const submittedListeningAnswers = ref([]);
const lastAutoPlayedQuestionId = ref('');
const autoPlayArmed = ref(true);
const showChinese = ref(false);
const answerCommonUrl = ref(null);
const listeningEntries = ref([]);
const noteDraft = ref('');
const noteSaving = ref(false);
const noteError = ref('');
const regeneratingImage = ref(false);
const judgeReason = ref('');
const judgePolished = ref('');
const audioVersions = reactive({});
const tutorChatRef = ref(null);
const quizCardRef = ref(null);
onMounted(async () => {
    // Unlock the feedback AudioContext on the first real gesture so the cue can
    // play from the async submit handler (see utils/feedbackSound.ts).
    const unlock = () => {
        if (soundEnabled.value) {
            unlockFeedbackSound();
        }
    };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true });
    window.addEventListener('keydown', handleQuizKeydown);
    // The cue setting lives in the server settings payload; load it so a quiz
    // opened directly (e.g. from a bookmark) honours it.
    void settingsStore.fetchSettings().catch(() => undefined);
    try {
        await store.loadQuiz(String(route.params.id));
        if (store.items.length === 0) {
            await store.fetchVocabulary().catch(() => undefined);
        }
        const needsListeningEntries = store.quizSession?.questions.some((question) => question.type === 'listening');
        if (needsListeningEntries) {
            if (store.listeningItems.length > 0) {
                listeningEntries.value = [...store.listeningItems];
            }
            else {
                listeningEntries.value = await api.getListening().catch(() => []);
            }
        }
    }
    catch (err) {
        error.value = err instanceof Error ? err.message : 'Failed to load quiz.';
    }
});
const currentIndex = computed(() => store.quizSession?.currentIndex ?? 0);
const currentQuestion = computed(() => {
    if (!store.quizSession) {
        return null;
    }
    return store.quizSession.questions[currentIndex.value] ?? null;
});
const total = computed(() => store.quizSession?.questions.length ?? 0);
const completed = computed(() => Boolean(store.quizSession?.completed));
const showSummary = computed(() => completed.value && !awaitingNext.value);
const score = computed(() => store.quizSession?.answers.filter((item) => item.isCorrect).length ?? 0);
const displayQuestion = computed(() => {
    if (awaitingNext.value || submitting.value) {
        return frozenQuestion.value ?? currentQuestion.value;
    }
    return currentQuestion.value;
});
const summaryBackTo = computed(() => store.quizSession?.sourceType ? '/tasks' : '/vocabulary');
const summaryLabel = computed(() => store.quizSession?.sourceType ? 'Back to Tasks' : 'Back to Vocabulary');
const displayIndex = computed(() => {
    if (!awaitingNext.value) {
        return currentIndex.value;
    }
    return Math.max(currentIndex.value - 1, 0);
});
const answerWordEntry = computed(() => {
    const question = displayQuestion.value;
    if (!awaitingNext.value || !question?.word) {
        return null;
    }
    // Vocabulary quizzes mix fill_blank and listening questions, and both reveal
    // the target word card. listening_task questions store the whole sentence in
    // `word`, so they fall through to the sentence card instead.
    if (question.type === 'listening' && store.quizSession?.sourceType === 'listening_task') {
        return null;
    }
    const target = normalizeWord(question.word);
    if (!target) {
        return null;
    }
    return store.items.find((item) => normalizeWord(item.text) === target) ?? null;
});
const answerSentenceEntry = computed(() => {
    const question = displayQuestion.value;
    if (!awaitingNext.value || question?.type !== 'listening') {
        return null;
    }
    const target = question.sentence.trim().replace(/\s+/g, ' ').toLowerCase();
    if (!target) {
        return null;
    }
    const candidates = [
        ...store.listeningItems,
        ...listeningEntries.value,
    ];
    return candidates.find((item) => (item.sentence.trim().replace(/\s+/g, ' ').toLowerCase() === target)) ?? null;
});
const answerSentenceText = computed(() => (answerSentenceEntry.value?.sentence ?? displayQuestion.value?.sentence ?? ''));
const noteTarget = computed(() => {
    const word = answerWordEntry.value;
    if (word) {
        return { kind: 'word', id: word.id, note: word.note ?? '' };
    }
    const sentence = answerSentenceEntry.value;
    if (sentence) {
        return { kind: 'listening', id: sentence.id, note: sentence.note ?? '' };
    }
    return null;
});
const canAppeal = computed(() => {
    const question = displayQuestion.value;
    if (!question || feedbackIsCorrect.value)
        return false;
    // Listening questions always get an appeal after a wrong answer. Keep the
    // existing image-only rule for fill-in-the-blank questions.
    return question.type === 'listening' || (question.type === 'fill_blank' && Boolean(question.imageUrl));
});
async function submit(payload) {
    if (submitting.value) {
        return;
    }
    if (awaitingNext.value) {
        autoPlayArmed.value = true;
        awaitingNext.value = false;
        frozenQuestion.value = null;
        submittedAnswer.value = '';
        submittedListeningAnswers.value = [];
        feedback.value = '';
        answer.value = '';
        judgeReason.value = '';
        judgePolished.value = '';
        return;
    }
    const question = currentQuestion.value;
    const response = question?.type === 'listening' && payload?.response
        ? payload.response.trim()
        : answer.value.trim();
    if (!question || !response) {
        return;
    }
    error.value = '';
    feedback.value = '';
    submitting.value = true;
    autoPlayArmed.value = false;
    frozenQuestion.value = question;
    try {
        const data = await store.submitQuizAnswer(question.id, response);
        const answerRecord = data.session.answers.find((item) => item.questionId === question.id);
        submittedAnswer.value = response;
        submittedListeningAnswers.value = payload?.blankAnswers ? [...payload.blankAnswers] : [];
        awaitingNext.value = true;
        const nextHint = data.session.completed
            ? 'Press Enter again to finish.'
            : 'Press Enter again for next question.';
        judgeReason.value = answerRecord?.reason ?? '';
        judgePolished.value = answerRecord?.corrected ?? '';
        if (answerRecord?.isCorrect) {
            feedbackIsCorrect.value = true;
            feedback.value = nextHint;
            playCue('correct');
        }
        else {
            feedbackIsCorrect.value = false;
            feedback.value = nextHint;
            playCue('incorrect');
        }
    }
    catch (err) {
        frozenQuestion.value = null;
        submittedListeningAnswers.value = [];
        error.value = err instanceof Error ? err.message : 'Failed to submit answer.';
    }
    finally {
        submitting.value = false;
    }
}
async function saveNote() {
    const target = noteTarget.value;
    if (!target || noteSaving.value) {
        return;
    }
    if (noteDraft.value === (target.note ?? '')) {
        return;
    }
    noteSaving.value = true;
    noteError.value = '';
    try {
        if (target.kind === 'word') {
            await store.saveWordNoteById(target.id, noteDraft.value);
        }
        else {
            const entry = await store.saveListeningNoteById(target.id, noteDraft.value);
            listeningEntries.value = listeningEntries.value.map((item) => (item.id === entry.id ? entry : item));
        }
    }
    catch (err) {
        noteError.value = err instanceof Error ? err.message : 'Failed to save the note.';
        noteDraft.value = target.note ?? '';
    }
    finally {
        noteSaving.value = false;
    }
}
async function regenerateQuestionImage() {
    const question = displayQuestion.value;
    const session = store.quizSession;
    if (!question || !session || regeneratingImage.value) {
        return;
    }
    error.value = '';
    regeneratingImage.value = true;
    try {
        const data = await api.regenerateQuizQuestionImage(session.id, question.id);
        store.setQuizSession(data.session);
        if (frozenQuestion.value?.id === question.id) {
            frozenQuestion.value = { ...frozenQuestion.value, imageUrl: data.imageUrl };
        }
    }
    catch (err) {
        error.value = err instanceof Error ? err.message : 'Image regeneration failed.';
    }
    finally {
        regeneratingImage.value = false;
    }
}
function handleAppealResolved(payload) {
    store.setQuizSession(payload.session);
    if (payload.accepted) {
        feedbackIsCorrect.value = true;
        feedback.value = payload.session.completed
            ? 'Press Enter again to finish.'
            : 'Press Enter again for next question.';
        playCue('correct');
    }
}
/**
 * Tab jumps to the tutor composer. Only while the tutor panel is mounted and
 * the press did not start inside it, so Tab still moves through the page (and
 * out of the composer) normally everywhere else.
 */
function handleQuizKeydown(event) {
    if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
        return;
    }
    if (!tutorChatRef.value) {
        return;
    }
    const target = event.target;
    if (target?.closest?.('.quiz-chat-float')) {
        return;
    }
    event.preventDefault();
    tutorChatRef.value.focusInput();
}
onBeforeUnmount(() => {
    window.removeEventListener('keydown', handleQuizKeydown);
});
watch(() => `${noteTarget.value?.kind ?? ''}:${noteTarget.value?.id ?? ''}`, () => {
    noteDraft.value = noteTarget.value?.note ?? '';
    noteError.value = '';
}, { immediate: true });
async function playAudio() {
    if (!displayQuestion.value?.audioUrl) {
        return;
    }
    const audio = new Audio(displayQuestion.value.audioUrl);
    try {
        await audio.play();
    }
    catch (err) {
        error.value = err instanceof Error ? err.message : 'Audio playback failed.';
    }
}
async function playAnswerWordAudio() {
    const entry = answerWordEntry.value;
    if (!entry) {
        return;
    }
    error.value = '';
    try {
        if (answerCommonUrl.value) {
            await new Audio(answerCommonUrl.value).play();
            return;
        }
        const version = audioVersions[entry.id];
        const directUrl = version && entry.audioFile
            ? buildMediaUrl(entry.audioFile, version)
            : getStoredMediaAudioUrl(entry.audioFile);
        const audioUrl = directUrl || await store.ensureWordAudio(entry.id);
        await new Audio(audioUrl).play();
    }
    catch (err) {
        error.value = err instanceof Error ? err.message : 'Audio playback failed.';
    }
}
async function regenerateAnswerWordAudio() {
    const entry = answerWordEntry.value;
    if (!entry) {
        return;
    }
    error.value = '';
    try {
        const { audioFile } = await api.regenerateWordAudio(entry.id);
        if (!audioFile) {
            return;
        }
        entry.audioFile = audioFile;
        clearCachedMediaUrl(audioFile);
        const version = (audioVersions[entry.id] ?? 0) + 1;
        audioVersions[entry.id] = version;
        await new Audio(buildMediaUrl(audioFile, version)).play();
    }
    catch (err) {
        error.value = err instanceof Error ? err.message : 'Audio regeneration failed.';
    }
}
async function playAnswerSentenceAudio() {
    const entry = answerSentenceEntry.value;
    if (!entry) {
        return;
    }
    error.value = '';
    try {
        const directUrl = getStoredMediaAudioUrl(entry.audioFile);
        const audioUrl = directUrl || await store.ensureListeningAudio(entry.id);
        await new Audio(audioUrl).play();
    }
    catch (err) {
        error.value = err instanceof Error ? err.message : 'Audio playback failed.';
    }
}
async function regenerateAnswerSentenceAudio() {
    const entry = answerSentenceEntry.value;
    if (!entry) {
        return;
    }
    error.value = '';
    try {
        const { audioFile } = await api.regenerateListeningAudio(entry.id);
        if (!audioFile) {
            return;
        }
        entry.audioFile = audioFile;
        clearCachedMediaUrl(audioFile);
        const version = (audioVersions[entry.id] ?? 0) + 1;
        audioVersions[entry.id] = version;
        await new Audio(buildMediaUrl(audioFile, version)).play();
    }
    catch (err) {
        error.value = err instanceof Error ? err.message : 'Audio regeneration failed.';
    }
}
watch(() => answerWordEntry.value?.text ?? '', async (text) => {
    if (!text) {
        answerCommonUrl.value = null;
        return;
    }
    try {
        const { audioUrl } = await api.hasCommonAudio(text);
        answerCommonUrl.value = audioUrl;
    }
    catch {
        answerCommonUrl.value = null;
    }
}, { immediate: true });
watch(() => [displayQuestion.value?.id, awaitingNext.value], async ([questionId, waiting]) => {
    const question = displayQuestion.value;
    if (!questionId || !question || waiting || !autoPlayArmed.value || question.type !== 'listening' || !question.audioUrl) {
        return;
    }
    if (lastAutoPlayedQuestionId.value === questionId) {
        return;
    }
    lastAutoPlayedQuestionId.value = questionId;
    try {
        const audio = new Audio(question.audioUrl);
        await audio.play();
    }
    catch {
        // Browser autoplay policies can block playback.
    }
}, { immediate: true });
debugger; /* PartiallyEnd: #3632/scriptSetup.vue */
const __VLS_ctx = {};
let __VLS_components;
let __VLS_directives;
__VLS_asFunctionalElement(__VLS_intrinsicElements.div, __VLS_intrinsicElements.div)({
    ...{ class: "quiz-page" },
});
if (__VLS_ctx.showSummary) {
    __VLS_asFunctionalElement(__VLS_intrinsicElements.section, __VLS_intrinsicElements.section)({
        ...{ class: "quiz-summary card" },
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
        ...{ class: "eyebrow" },
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.h1, __VLS_intrinsicElements.h1)({});
    (__VLS_ctx.score);
    (__VLS_ctx.total);
    __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
        ...{ class: "subtle-copy" },
    });
    const __VLS_0 = {}.RouterLink;
    /** @type {[typeof __VLS_components.RouterLink, typeof __VLS_components.RouterLink, ]} */ ;
    // @ts-ignore
    const __VLS_1 = __VLS_asFunctionalComponent(__VLS_0, new __VLS_0({
        ...{ class: "button button-primary" },
        to: (__VLS_ctx.summaryBackTo),
    }));
    const __VLS_2 = __VLS_1({
        ...{ class: "button button-primary" },
        to: (__VLS_ctx.summaryBackTo),
    }, ...__VLS_functionalComponentArgsRest(__VLS_1));
    __VLS_3.slots.default;
    (__VLS_ctx.summaryLabel);
    var __VLS_3;
}
else {
    /** @type {[typeof QuizCard, ]} */ ;
    // @ts-ignore
    const __VLS_4 = __VLS_asFunctionalComponent(QuizCard, new QuizCard({
        ...{ 'onSubmit': {} },
        ...{ 'onPlayAudio': {} },
        ...{ 'onRegenerateImage': {} },
        ref: "quizCardRef",
        modelValue: (__VLS_ctx.answer),
        submittedAnswer: (__VLS_ctx.submittedAnswer),
        submittedListeningAnswers: (__VLS_ctx.submittedListeningAnswers),
        feedback: (__VLS_ctx.feedback),
        feedbackIsCorrect: (__VLS_ctx.feedbackIsCorrect),
        question: (__VLS_ctx.displayQuestion),
        index: (__VLS_ctx.displayIndex),
        total: (__VLS_ctx.total),
        submitting: (__VLS_ctx.submitting),
        awaitingNext: (__VLS_ctx.awaitingNext),
        regeneratingImage: (__VLS_ctx.regeneratingImage),
        judgeReason: (__VLS_ctx.judgeReason),
        judgePolished: (__VLS_ctx.judgePolished),
        sourceType: (__VLS_ctx.store.quizSession?.sourceType ?? 'vocabulary_task'),
    }));
    const __VLS_5 = __VLS_4({
        ...{ 'onSubmit': {} },
        ...{ 'onPlayAudio': {} },
        ...{ 'onRegenerateImage': {} },
        ref: "quizCardRef",
        modelValue: (__VLS_ctx.answer),
        submittedAnswer: (__VLS_ctx.submittedAnswer),
        submittedListeningAnswers: (__VLS_ctx.submittedListeningAnswers),
        feedback: (__VLS_ctx.feedback),
        feedbackIsCorrect: (__VLS_ctx.feedbackIsCorrect),
        question: (__VLS_ctx.displayQuestion),
        index: (__VLS_ctx.displayIndex),
        total: (__VLS_ctx.total),
        submitting: (__VLS_ctx.submitting),
        awaitingNext: (__VLS_ctx.awaitingNext),
        regeneratingImage: (__VLS_ctx.regeneratingImage),
        judgeReason: (__VLS_ctx.judgeReason),
        judgePolished: (__VLS_ctx.judgePolished),
        sourceType: (__VLS_ctx.store.quizSession?.sourceType ?? 'vocabulary_task'),
    }, ...__VLS_functionalComponentArgsRest(__VLS_4));
    let __VLS_7;
    let __VLS_8;
    let __VLS_9;
    const __VLS_10 = {
        onSubmit: (__VLS_ctx.submit)
    };
    const __VLS_11 = {
        onPlayAudio: (__VLS_ctx.playAudio)
    };
    const __VLS_12 = {
        onRegenerateImage: (__VLS_ctx.regenerateQuestionImage)
    };
    /** @type {typeof __VLS_ctx.quizCardRef} */ ;
    var __VLS_13 = {};
    var __VLS_6;
    if (__VLS_ctx.awaitingNext && __VLS_ctx.displayQuestion) {
        __VLS_asFunctionalElement(__VLS_intrinsicElements.div, __VLS_intrinsicElements.div)({
            ...{ class: "quiz-answer-stack" },
        });
        if (__VLS_ctx.answerWordEntry) {
            /** @type {[typeof WordDetailPanel, ]} */ ;
            // @ts-ignore
            const __VLS_15 = __VLS_asFunctionalComponent(WordDetailPanel, new WordDetailPanel({
                ...{ 'onToggleTranslation': {} },
                ...{ 'onPlayAudio': {} },
                ...{ 'onRegenerateAudio': {} },
                word: (__VLS_ctx.answerWordEntry),
                showChinese: (__VLS_ctx.showChinese),
                loading: (false),
                hasCommonAudio: (!!__VLS_ctx.answerCommonUrl),
                hideNote: (true),
                hideChat: (true),
                hideDelete: (true),
            }));
            const __VLS_16 = __VLS_15({
                ...{ 'onToggleTranslation': {} },
                ...{ 'onPlayAudio': {} },
                ...{ 'onRegenerateAudio': {} },
                word: (__VLS_ctx.answerWordEntry),
                showChinese: (__VLS_ctx.showChinese),
                loading: (false),
                hasCommonAudio: (!!__VLS_ctx.answerCommonUrl),
                hideNote: (true),
                hideChat: (true),
                hideDelete: (true),
            }, ...__VLS_functionalComponentArgsRest(__VLS_15));
            let __VLS_18;
            let __VLS_19;
            let __VLS_20;
            const __VLS_21 = {
                onToggleTranslation: (...[$event]) => {
                    if (!!(__VLS_ctx.showSummary))
                        return;
                    if (!(__VLS_ctx.awaitingNext && __VLS_ctx.displayQuestion))
                        return;
                    if (!(__VLS_ctx.answerWordEntry))
                        return;
                    __VLS_ctx.showChinese = !__VLS_ctx.showChinese;
                }
            };
            const __VLS_22 = {
                onPlayAudio: (__VLS_ctx.playAnswerWordAudio)
            };
            const __VLS_23 = {
                onRegenerateAudio: (__VLS_ctx.regenerateAnswerWordAudio)
            };
            var __VLS_17;
        }
        else if (__VLS_ctx.answerSentenceEntry) {
            /** @type {[typeof SentenceDetailPanel, ]} */ ;
            // @ts-ignore
            const __VLS_24 = __VLS_asFunctionalComponent(SentenceDetailPanel, new SentenceDetailPanel({
                ...{ 'onPlayAudio': {} },
                ...{ 'onRegenerateAudio': {} },
                sentence: (__VLS_ctx.answerSentenceEntry),
                loading: (false),
                hideNote: (true),
                hideChat: (true),
                hideDelete: (true),
            }));
            const __VLS_25 = __VLS_24({
                ...{ 'onPlayAudio': {} },
                ...{ 'onRegenerateAudio': {} },
                sentence: (__VLS_ctx.answerSentenceEntry),
                loading: (false),
                hideNote: (true),
                hideChat: (true),
                hideDelete: (true),
            }, ...__VLS_functionalComponentArgsRest(__VLS_24));
            let __VLS_27;
            let __VLS_28;
            let __VLS_29;
            const __VLS_30 = {
                onPlayAudio: (__VLS_ctx.playAnswerSentenceAudio)
            };
            const __VLS_31 = {
                onRegenerateAudio: (__VLS_ctx.regenerateAnswerSentenceAudio)
            };
            var __VLS_26;
        }
        else if (__VLS_ctx.displayQuestion.type === 'listening' && __VLS_ctx.store.quizSession?.sourceType !== 'vocabulary_task') {
            __VLS_asFunctionalElement(__VLS_intrinsicElements.section, __VLS_intrinsicElements.section)({
                ...{ class: "card quiz-sentence-card" },
            });
            __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
                ...{ class: "eyebrow" },
            });
            __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
                ...{ class: "quiz-sentence-text" },
            });
            (__VLS_ctx.answerSentenceText);
        }
        if (__VLS_ctx.noteTarget) {
            __VLS_asFunctionalElement(__VLS_intrinsicElements.label, __VLS_intrinsicElements.label)({
                ...{ class: "card quiz-note-card field" },
            });
            __VLS_asFunctionalElement(__VLS_intrinsicElements.span, __VLS_intrinsicElements.span)({
                ...{ class: "eyebrow" },
            });
            __VLS_asFunctionalElement(__VLS_intrinsicElements.textarea)({
                ...{ onChange: (__VLS_ctx.saveNote) },
                value: (__VLS_ctx.noteDraft),
                rows: "3",
                placeholder: "Add your own note...",
                disabled: (__VLS_ctx.noteSaving),
            });
            if (__VLS_ctx.noteSaving) {
                __VLS_asFunctionalElement(__VLS_intrinsicElements.span, __VLS_intrinsicElements.span)({
                    ...{ class: "subtle-copy quiz-note-status" },
                });
            }
            else if (__VLS_ctx.noteError) {
                __VLS_asFunctionalElement(__VLS_intrinsicElements.span, __VLS_intrinsicElements.span)({
                    ...{ class: "error-text quiz-note-status" },
                });
                (__VLS_ctx.noteError);
            }
        }
    }
    if (__VLS_ctx.awaitingNext && __VLS_ctx.displayQuestion) {
        /** @type {[typeof QuizChatBox, ]} */ ;
        // @ts-ignore
        const __VLS_32 = __VLS_asFunctionalComponent(QuizChatBox, new QuizChatBox({
            ...{ 'onAppealResolved': {} },
            ...{ 'onDismiss': {} },
            ref: "tutorChatRef",
            sessionId: (__VLS_ctx.store.quizSession?.id ?? ''),
            questionId: (__VLS_ctx.displayQuestion.id),
            word: (__VLS_ctx.displayQuestion.word),
            sentence: (__VLS_ctx.displayQuestion.sentence),
            type: (__VLS_ctx.displayQuestion.type),
            answer: (__VLS_ctx.displayQuestion.answer),
            userResponse: (__VLS_ctx.submittedAnswer),
            isCorrect: (__VLS_ctx.feedbackIsCorrect),
            canAppeal: (__VLS_ctx.canAppeal),
            questionIndex: (__VLS_ctx.displayIndex),
        }));
        const __VLS_33 = __VLS_32({
            ...{ 'onAppealResolved': {} },
            ...{ 'onDismiss': {} },
            ref: "tutorChatRef",
            sessionId: (__VLS_ctx.store.quizSession?.id ?? ''),
            questionId: (__VLS_ctx.displayQuestion.id),
            word: (__VLS_ctx.displayQuestion.word),
            sentence: (__VLS_ctx.displayQuestion.sentence),
            type: (__VLS_ctx.displayQuestion.type),
            answer: (__VLS_ctx.displayQuestion.answer),
            userResponse: (__VLS_ctx.submittedAnswer),
            isCorrect: (__VLS_ctx.feedbackIsCorrect),
            canAppeal: (__VLS_ctx.canAppeal),
            questionIndex: (__VLS_ctx.displayIndex),
        }, ...__VLS_functionalComponentArgsRest(__VLS_32));
        let __VLS_35;
        let __VLS_36;
        let __VLS_37;
        const __VLS_38 = {
            onAppealResolved: (__VLS_ctx.handleAppealResolved)
        };
        const __VLS_39 = {
            onDismiss: (...[$event]) => {
                if (!!(__VLS_ctx.showSummary))
                    return;
                if (!(__VLS_ctx.awaitingNext && __VLS_ctx.displayQuestion))
                    return;
                __VLS_ctx.quizCardRef?.focusNextControl();
            }
        };
        /** @type {typeof __VLS_ctx.tutorChatRef} */ ;
        var __VLS_40 = {};
        var __VLS_34;
    }
    if (__VLS_ctx.error) {
        __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
            ...{ class: "error-text quiz-error" },
        });
        (__VLS_ctx.error);
    }
}
/** @type {__VLS_StyleScopedClasses['quiz-page']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-summary']} */ ;
/** @type {__VLS_StyleScopedClasses['card']} */ ;
/** @type {__VLS_StyleScopedClasses['eyebrow']} */ ;
/** @type {__VLS_StyleScopedClasses['subtle-copy']} */ ;
/** @type {__VLS_StyleScopedClasses['button']} */ ;
/** @type {__VLS_StyleScopedClasses['button-primary']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-answer-stack']} */ ;
/** @type {__VLS_StyleScopedClasses['card']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-sentence-card']} */ ;
/** @type {__VLS_StyleScopedClasses['eyebrow']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-sentence-text']} */ ;
/** @type {__VLS_StyleScopedClasses['card']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-note-card']} */ ;
/** @type {__VLS_StyleScopedClasses['field']} */ ;
/** @type {__VLS_StyleScopedClasses['eyebrow']} */ ;
/** @type {__VLS_StyleScopedClasses['subtle-copy']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-note-status']} */ ;
/** @type {__VLS_StyleScopedClasses['error-text']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-note-status']} */ ;
/** @type {__VLS_StyleScopedClasses['error-text']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-error']} */ ;
// @ts-ignore
var __VLS_14 = __VLS_13, __VLS_41 = __VLS_40;
var __VLS_dollars;
const __VLS_self = (await import('vue')).defineComponent({
    setup() {
        return {
            RouterLink: RouterLink,
            QuizCard: QuizCard,
            QuizChatBox: QuizChatBox,
            SentenceDetailPanel: SentenceDetailPanel,
            WordDetailPanel: WordDetailPanel,
            store: store,
            answer: answer,
            error: error,
            submitting: submitting,
            feedback: feedback,
            feedbackIsCorrect: feedbackIsCorrect,
            awaitingNext: awaitingNext,
            submittedAnswer: submittedAnswer,
            submittedListeningAnswers: submittedListeningAnswers,
            showChinese: showChinese,
            answerCommonUrl: answerCommonUrl,
            noteDraft: noteDraft,
            noteSaving: noteSaving,
            noteError: noteError,
            regeneratingImage: regeneratingImage,
            judgeReason: judgeReason,
            judgePolished: judgePolished,
            tutorChatRef: tutorChatRef,
            quizCardRef: quizCardRef,
            total: total,
            showSummary: showSummary,
            score: score,
            displayQuestion: displayQuestion,
            summaryBackTo: summaryBackTo,
            summaryLabel: summaryLabel,
            displayIndex: displayIndex,
            answerWordEntry: answerWordEntry,
            answerSentenceEntry: answerSentenceEntry,
            answerSentenceText: answerSentenceText,
            noteTarget: noteTarget,
            canAppeal: canAppeal,
            submit: submit,
            saveNote: saveNote,
            regenerateQuestionImage: regenerateQuestionImage,
            handleAppealResolved: handleAppealResolved,
            playAudio: playAudio,
            playAnswerWordAudio: playAnswerWordAudio,
            regenerateAnswerWordAudio: regenerateAnswerWordAudio,
            playAnswerSentenceAudio: playAnswerSentenceAudio,
            regenerateAnswerSentenceAudio: regenerateAnswerSentenceAudio,
        };
    },
});
export default (await import('vue')).defineComponent({
    setup() {
        return {};
    },
});
; /* PartiallyEnd: #4569/main.vue */
