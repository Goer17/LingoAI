import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { api } from '@/services/api';
const route = useRoute();
const router = useRouter();
const taskId = String(route.params.taskId ?? '');
const task = ref(null);
const round = ref(null);
const loading = ref(true);
const error = ref('');
const index = ref(0);
const draft = ref('');
const judging = ref(false);
const revealed = ref(false);
const finishedRound = ref(null);
const starting = ref(false);
const chat = ref([]);
const chatDraft = ref('');
const chatLoading = ref(false);
const chatError = ref('');
let pollTimer = null;
const current = computed(() => round.value?.questions[index.value] ?? null);
const total = computed(() => round.value?.questions.length ?? 0);
const correctCount = computed(() => (round.value?.questions.filter((question) => question.isCorrect === true).length ?? 0));
const failed = computed(() => task.value?.status === 'failed');
const headerTitle = computed(() => {
    const titles = round.value?.topicTitles ?? [];
    return titles.length ? titles.join(' + ') : 'Translation practice';
});
function stopPolling() {
    if (pollTimer) {
        clearTimeout(pollTimer);
        pollTimer = null;
    }
}
async function load(allowPoll = true) {
    try {
        const data = await api.getExpressionTask(taskId);
        task.value = data.task;
        round.value = data.round;
        loading.value = false;
        if (data.task.status === 'pending' && allowPoll) {
            pollTimer = setTimeout(() => void load(true), 2500);
            return;
        }
        if (data.round && data.round.completedAt) {
            finishedRound.value = data.round;
        }
        // Resume after a reload: jump to the first unanswered question.
        const firstOpen = data.round?.questions.findIndex((question) => question.isCorrect === undefined) ?? -1;
        if (firstOpen >= 0) {
            index.value = firstOpen;
        }
    }
    catch (err) {
        loading.value = false;
        error.value = err instanceof Error ? err.message : 'Failed to load the practice round.';
    }
}
async function submit() {
    const question = current.value;
    const roundId = round.value?.id;
    const answer = draft.value.trim();
    if (!question || !roundId || !answer || judging.value || revealed.value) {
        return;
    }
    error.value = '';
    judging.value = true;
    try {
        const data = await api.submitExpressionAnswer(roundId, question.id, answer);
        round.value = data.round;
        revealed.value = true;
    }
    catch (err) {
        error.value = err instanceof Error ? err.message : 'Failed to check the answer.';
    }
    finally {
        judging.value = false;
    }
}
/** Follow-up question about the item that was just marked. */
async function askTutor() {
    const question = current.value;
    const roundId = round.value?.id;
    const message = chatDraft.value.trim();
    if (!question || !roundId || !message || chatLoading.value) {
        return;
    }
    chatError.value = '';
    chatLoading.value = true;
    chatDraft.value = '';
    chat.value = [...chat.value, { role: 'user', content: message }];
    try {
        const data = await api.askExpressionTutor(roundId, question.id, message, chat.value.slice(0, -1));
        chat.value = [...chat.value, { role: 'assistant', content: data.reply }];
    }
    catch (err) {
        chatError.value = err instanceof Error ? err.message : 'Tutor chat failed.';
    }
    finally {
        chatLoading.value = false;
    }
}
async function next() {
    revealed.value = false;
    draft.value = '';
    chat.value = [];
    chatDraft.value = '';
    chatError.value = '';
    if (index.value + 1 < total.value) {
        index.value += 1;
        return;
    }
    const roundId = round.value?.id;
    if (!roundId) {
        return;
    }
    try {
        const finished = await api.finishExpressionRound(roundId);
        finishedRound.value = finished;
        round.value = finished;
    }
    catch (err) {
        error.value = err instanceof Error ? err.message : 'Failed to finish the round.';
    }
}
async function startAnother() {
    starting.value = true;
    error.value = '';
    try {
        const topicIds = round.value?.topicIds ?? [];
        const nextTask = await api.createExpressionPractice(topicIds[0]);
        await router.push(`/expression-practice/${nextTask.id}`);
        window.location.reload();
    }
    catch (err) {
        error.value = err instanceof Error ? err.message : 'Failed to start another round.';
    }
    finally {
        starting.value = false;
    }
}
onMounted(() => {
    void load(true);
});
onBeforeUnmount(stopPolling);
debugger; /* PartiallyEnd: #3632/scriptSetup.vue */
const __VLS_ctx = {};
let __VLS_components;
let __VLS_directives;
__VLS_asFunctionalElement(__VLS_intrinsicElements.section, __VLS_intrinsicElements.section)({
    ...{ class: "practice-page" },
});
__VLS_asFunctionalElement(__VLS_intrinsicElements.header, __VLS_intrinsicElements.header)({
    ...{ class: "practice-head" },
});
__VLS_asFunctionalElement(__VLS_intrinsicElements.div, __VLS_intrinsicElements.div)({});
__VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
    ...{ class: "eyebrow" },
});
__VLS_asFunctionalElement(__VLS_intrinsicElements.h2, __VLS_intrinsicElements.h2)({});
(__VLS_ctx.headerTitle);
__VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
    ...{ class: "muted-text practice-sub" },
});
const __VLS_0 = {}.RouterLink;
/** @type {[typeof __VLS_components.RouterLink, typeof __VLS_components.RouterLink, ]} */ ;
// @ts-ignore
const __VLS_1 = __VLS_asFunctionalComponent(__VLS_0, new __VLS_0({
    ...{ class: "button button-secondary button-tight" },
    to: "/writing",
}));
const __VLS_2 = __VLS_1({
    ...{ class: "button button-secondary button-tight" },
    to: "/writing",
}, ...__VLS_functionalComponentArgsRest(__VLS_1));
__VLS_3.slots.default;
var __VLS_3;
if (__VLS_ctx.error) {
    __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
        ...{ class: "error-text" },
    });
    (__VLS_ctx.error);
}
if (__VLS_ctx.loading) {
    __VLS_asFunctionalElement(__VLS_intrinsicElements.section, __VLS_intrinsicElements.section)({
        ...{ class: "card practice-card" },
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
        ...{ class: "empty-copy" },
    });
}
else if (__VLS_ctx.failed) {
    __VLS_asFunctionalElement(__VLS_intrinsicElements.section, __VLS_intrinsicElements.section)({
        ...{ class: "card practice-card" },
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
        ...{ class: "eyebrow" },
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
        ...{ class: "empty-copy" },
    });
    (__VLS_ctx.task?.error || 'Question generation failed.');
    const __VLS_4 = {}.RouterLink;
    /** @type {[typeof __VLS_components.RouterLink, typeof __VLS_components.RouterLink, ]} */ ;
    // @ts-ignore
    const __VLS_5 = __VLS_asFunctionalComponent(__VLS_4, new __VLS_4({
        ...{ class: "button button-primary" },
        to: "/tasks",
    }));
    const __VLS_6 = __VLS_5({
        ...{ class: "button button-primary" },
        to: "/tasks",
    }, ...__VLS_functionalComponentArgsRest(__VLS_5));
    __VLS_7.slots.default;
    var __VLS_7;
}
else if (__VLS_ctx.finishedRound) {
    __VLS_asFunctionalElement(__VLS_intrinsicElements.section, __VLS_intrinsicElements.section)({
        ...{ class: "card practice-card" },
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
        ...{ class: "eyebrow" },
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.h3, __VLS_intrinsicElements.h3)({});
    (Math.round((__VLS_ctx.finishedRound.accuracy ?? 0) * 100));
    __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
        ...{ class: "muted-text" },
    });
    (__VLS_ctx.correctCount);
    (__VLS_ctx.finishedRound.questions.length);
    __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
        ...{ class: "practice-familiarity" },
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.strong, __VLS_intrinsicElements.strong)({});
    (__VLS_ctx.finishedRound.familiarityBefore ?? 0);
    (__VLS_ctx.finishedRound.familiarityAfter ?? 0);
    if (__VLS_ctx.finishedRound.knownAfter) {
        __VLS_asFunctionalElement(__VLS_intrinsicElements.span, __VLS_intrinsicElements.span)({
            ...{ class: "practice-known" },
        });
    }
    __VLS_asFunctionalElement(__VLS_intrinsicElements.div, __VLS_intrinsicElements.div)({
        ...{ class: "practice-summary-actions" },
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.button, __VLS_intrinsicElements.button)({
        ...{ onClick: (__VLS_ctx.startAnother) },
        ...{ class: "button button-primary" },
        type: "button",
        disabled: (__VLS_ctx.starting),
    });
    (__VLS_ctx.starting ? 'Building…' : 'Practise again');
    const __VLS_8 = {}.RouterLink;
    /** @type {[typeof __VLS_components.RouterLink, typeof __VLS_components.RouterLink, ]} */ ;
    // @ts-ignore
    const __VLS_9 = __VLS_asFunctionalComponent(__VLS_8, new __VLS_8({
        ...{ class: "button button-secondary" },
        to: "/writing",
    }));
    const __VLS_10 = __VLS_9({
        ...{ class: "button button-secondary" },
        to: "/writing",
    }, ...__VLS_functionalComponentArgsRest(__VLS_9));
    __VLS_11.slots.default;
    var __VLS_11;
}
else if (__VLS_ctx.current) {
    __VLS_asFunctionalElement(__VLS_intrinsicElements.section, __VLS_intrinsicElements.section)({
        ...{ class: "card practice-card" },
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.div, __VLS_intrinsicElements.div)({
        ...{ class: "practice-progress" },
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.span, __VLS_intrinsicElements.span)({});
    (__VLS_ctx.index + 1);
    (__VLS_ctx.total);
    __VLS_asFunctionalElement(__VLS_intrinsicElements.span, __VLS_intrinsicElements.span)({
        ...{ class: "muted-text" },
    });
    (__VLS_ctx.correctCount);
    __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
        ...{ class: "practice-chinese" },
    });
    (__VLS_ctx.current.chinese);
    __VLS_asFunctionalElement(__VLS_intrinsicElements.textarea)({
        ...{ onKeydown: (__VLS_ctx.submit) },
        value: (__VLS_ctx.draft),
        ...{ class: "practice-input" },
        rows: "3",
        placeholder: "Your English translation…",
        disabled: (__VLS_ctx.judging || __VLS_ctx.revealed),
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.div, __VLS_intrinsicElements.div)({
        ...{ class: "practice-actions" },
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.span, __VLS_intrinsicElements.span)({
        ...{ class: "muted-text practice-hint" },
    });
    if (!__VLS_ctx.revealed) {
        __VLS_asFunctionalElement(__VLS_intrinsicElements.button, __VLS_intrinsicElements.button)({
            ...{ onClick: (__VLS_ctx.submit) },
            ...{ class: "button button-primary" },
            type: "button",
            disabled: (__VLS_ctx.judging || !__VLS_ctx.draft.trim()),
        });
        (__VLS_ctx.judging ? 'Checking…' : 'Submit');
    }
    else {
        __VLS_asFunctionalElement(__VLS_intrinsicElements.button, __VLS_intrinsicElements.button)({
            ...{ onClick: (__VLS_ctx.next) },
            ...{ class: "button button-primary" },
            type: "button",
        });
        (__VLS_ctx.index + 1 === __VLS_ctx.total ? 'Finish' : 'Next');
    }
    if (__VLS_ctx.revealed) {
        __VLS_asFunctionalElement(__VLS_intrinsicElements.div, __VLS_intrinsicElements.div)({
            ...{ class: "practice-verdict" },
            ...{ class: (__VLS_ctx.current.isCorrect ? 'is-correct' : 'is-wrong') },
        });
        __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
            ...{ class: "practice-verdict-label" },
        });
        (__VLS_ctx.current.isCorrect ? 'Correct' : 'Not quite');
        __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
            ...{ class: "practice-verdict-reason" },
        });
        (__VLS_ctx.current.reason);
        __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
            ...{ class: "practice-verdict-line" },
        });
        __VLS_asFunctionalElement(__VLS_intrinsicElements.span, __VLS_intrinsicElements.span)({});
        (__VLS_ctx.current.corrected || __VLS_ctx.current.answer);
        __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
            ...{ class: "practice-verdict-line" },
        });
        __VLS_asFunctionalElement(__VLS_intrinsicElements.span, __VLS_intrinsicElements.span)({});
        (__VLS_ctx.current.reference);
    }
    if (__VLS_ctx.revealed) {
        __VLS_asFunctionalElement(__VLS_intrinsicElements.form, __VLS_intrinsicElements.form)({
            ...{ onSubmit: (__VLS_ctx.askTutor) },
            ...{ class: "practice-chat" },
        });
        if (__VLS_ctx.chat.length) {
            __VLS_asFunctionalElement(__VLS_intrinsicElements.div, __VLS_intrinsicElements.div)({
                ...{ class: "practice-chat-log" },
            });
            for (const [turn, i] of __VLS_getVForSourceType((__VLS_ctx.chat))) {
                __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
                    key: (i),
                    ...{ class: "practice-chat-turn" },
                    ...{ class: (turn.role) },
                });
                __VLS_asFunctionalElement(__VLS_intrinsicElements.span, __VLS_intrinsicElements.span)({
                    ...{ class: "practice-chat-role" },
                });
                (turn.role === 'user' ? 'You' : 'Tutor');
                __VLS_asFunctionalElement(__VLS_intrinsicElements.span, __VLS_intrinsicElements.span)({
                    ...{ class: "practice-chat-text" },
                });
                (turn.content);
            }
        }
        __VLS_asFunctionalElement(__VLS_intrinsicElements.div, __VLS_intrinsicElements.div)({
            ...{ class: "practice-chat-form" },
        });
        __VLS_asFunctionalElement(__VLS_intrinsicElements.input)({
            value: (__VLS_ctx.chatDraft),
            type: "text",
            placeholder: "Ask the tutor about this sentence…",
            disabled: (__VLS_ctx.chatLoading),
        });
        __VLS_asFunctionalElement(__VLS_intrinsicElements.button, __VLS_intrinsicElements.button)({
            ...{ class: "button button-secondary button-tight" },
            type: "submit",
            disabled: (__VLS_ctx.chatLoading || !__VLS_ctx.chatDraft.trim()),
        });
        (__VLS_ctx.chatLoading ? 'Thinking…' : 'Ask');
        if (__VLS_ctx.chatError) {
            __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
                ...{ class: "error-text practice-chat-error" },
            });
            (__VLS_ctx.chatError);
        }
    }
}
/** @type {__VLS_StyleScopedClasses['practice-page']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-head']} */ ;
/** @type {__VLS_StyleScopedClasses['eyebrow']} */ ;
/** @type {__VLS_StyleScopedClasses['muted-text']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-sub']} */ ;
/** @type {__VLS_StyleScopedClasses['button']} */ ;
/** @type {__VLS_StyleScopedClasses['button-secondary']} */ ;
/** @type {__VLS_StyleScopedClasses['button-tight']} */ ;
/** @type {__VLS_StyleScopedClasses['error-text']} */ ;
/** @type {__VLS_StyleScopedClasses['card']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-card']} */ ;
/** @type {__VLS_StyleScopedClasses['empty-copy']} */ ;
/** @type {__VLS_StyleScopedClasses['card']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-card']} */ ;
/** @type {__VLS_StyleScopedClasses['eyebrow']} */ ;
/** @type {__VLS_StyleScopedClasses['empty-copy']} */ ;
/** @type {__VLS_StyleScopedClasses['button']} */ ;
/** @type {__VLS_StyleScopedClasses['button-primary']} */ ;
/** @type {__VLS_StyleScopedClasses['card']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-card']} */ ;
/** @type {__VLS_StyleScopedClasses['eyebrow']} */ ;
/** @type {__VLS_StyleScopedClasses['muted-text']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-familiarity']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-known']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-summary-actions']} */ ;
/** @type {__VLS_StyleScopedClasses['button']} */ ;
/** @type {__VLS_StyleScopedClasses['button-primary']} */ ;
/** @type {__VLS_StyleScopedClasses['button']} */ ;
/** @type {__VLS_StyleScopedClasses['button-secondary']} */ ;
/** @type {__VLS_StyleScopedClasses['card']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-card']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-progress']} */ ;
/** @type {__VLS_StyleScopedClasses['muted-text']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-chinese']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-input']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-actions']} */ ;
/** @type {__VLS_StyleScopedClasses['muted-text']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-hint']} */ ;
/** @type {__VLS_StyleScopedClasses['button']} */ ;
/** @type {__VLS_StyleScopedClasses['button-primary']} */ ;
/** @type {__VLS_StyleScopedClasses['button']} */ ;
/** @type {__VLS_StyleScopedClasses['button-primary']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-verdict']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-verdict-label']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-verdict-reason']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-verdict-line']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-verdict-line']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-chat']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-chat-log']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-chat-turn']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-chat-role']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-chat-text']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-chat-form']} */ ;
/** @type {__VLS_StyleScopedClasses['button']} */ ;
/** @type {__VLS_StyleScopedClasses['button-secondary']} */ ;
/** @type {__VLS_StyleScopedClasses['button-tight']} */ ;
/** @type {__VLS_StyleScopedClasses['error-text']} */ ;
/** @type {__VLS_StyleScopedClasses['practice-chat-error']} */ ;
var __VLS_dollars;
const __VLS_self = (await import('vue')).defineComponent({
    setup() {
        return {
            RouterLink: RouterLink,
            task: task,
            loading: loading,
            error: error,
            index: index,
            draft: draft,
            judging: judging,
            revealed: revealed,
            finishedRound: finishedRound,
            starting: starting,
            chat: chat,
            chatDraft: chatDraft,
            chatLoading: chatLoading,
            chatError: chatError,
            current: current,
            total: total,
            correctCount: correctCount,
            failed: failed,
            headerTitle: headerTitle,
            submit: submit,
            askTutor: askTutor,
            next: next,
            startAnother: startAnother,
        };
    },
});
export default (await import('vue')).defineComponent({
    setup() {
        return {};
    },
});
; /* PartiallyEnd: #4569/main.vue */
