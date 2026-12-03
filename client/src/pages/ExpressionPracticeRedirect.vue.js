import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { api } from '@/services/api';
/**
 * Compatibility entry point for /expression-practice/:taskId.
 *
 * Practice now runs in the normal quiz page. Links created before that change
 * (or a stale client bundle) still land here: wait for the background
 * generation, then hand over to /quiz/<sessionId>.
 */
const route = useRoute();
const router = useRouter();
const taskId = String(route.params.taskId ?? '');
const error = ref('');
const detail = ref('Preparing the translation round…');
const done = ref(false);
const heading = computed(() => (error.value ? 'Could not open the practice' : 'Opening practice…'));
let timer = null;
const startedAt = Date.now();
async function poll() {
    try {
        const task = await api.getExpressionTask(taskId);
        if (task.status === 'ready' && !task.quizSessionId) {
            // Task created before practice moved into the quiz page: attach a session.
            const resumed = await api.resumeExpressionTask(taskId);
            if (resumed.quizSessionId) {
                done.value = true;
                await router.replace(`/quiz/${resumed.quizSessionId}`);
                return;
            }
            error.value = 'This practice has no questions any more. Start a new one from the notes page.';
            return;
        }
        if (task.status === 'ready' && task.quizSessionId) {
            done.value = true;
            await router.replace(`/quiz/${task.quizSessionId}`);
            return;
        }
        if (task.status === 'failed') {
            error.value = task.error || 'Question generation failed.';
            return;
        }
        if (Date.now() - startedAt > 180000) {
            error.value = 'Generation is taking longer than usual. Try again from the notes page.';
            return;
        }
        timer = setTimeout(poll, 2500);
    }
    catch (err) {
        error.value = err instanceof Error ? err.message : 'Practice task not found.';
    }
}
onMounted(poll);
onBeforeUnmount(() => {
    if (timer) {
        clearTimeout(timer);
    }
});
debugger; /* PartiallyEnd: #3632/scriptSetup.vue */
const __VLS_ctx = {};
let __VLS_components;
let __VLS_directives;
__VLS_asFunctionalElement(__VLS_intrinsicElements.section, __VLS_intrinsicElements.section)({
    ...{ class: "practice-redirect" },
});
__VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
    ...{ class: "eyebrow" },
});
__VLS_asFunctionalElement(__VLS_intrinsicElements.h2, __VLS_intrinsicElements.h2)({});
(__VLS_ctx.heading);
__VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
    ...{ class: "muted-text" },
});
(__VLS_ctx.detail);
if (__VLS_ctx.error) {
    __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
        ...{ class: "error-text" },
    });
    (__VLS_ctx.error);
}
if (__VLS_ctx.done) {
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
}
/** @type {__VLS_StyleScopedClasses['practice-redirect']} */ ;
/** @type {__VLS_StyleScopedClasses['eyebrow']} */ ;
/** @type {__VLS_StyleScopedClasses['muted-text']} */ ;
/** @type {__VLS_StyleScopedClasses['error-text']} */ ;
/** @type {__VLS_StyleScopedClasses['button']} */ ;
/** @type {__VLS_StyleScopedClasses['button-secondary']} */ ;
/** @type {__VLS_StyleScopedClasses['button-tight']} */ ;
var __VLS_dollars;
const __VLS_self = (await import('vue')).defineComponent({
    setup() {
        return {
            RouterLink: RouterLink,
            error: error,
            detail: detail,
            done: done,
            heading: heading,
        };
    },
});
export default (await import('vue')).defineComponent({
    setup() {
        return {};
    },
});
; /* PartiallyEnd: #4569/main.vue */
