import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { Scale } from 'lucide-vue-next';
import { api } from '@/services/api';
const props = defineProps();
const emit = defineEmits();
const POSITION_KEY = 'lingoai-quiz-tutor-position';
const position = ref(null);
const dragging = ref(false);
const floatStyle = computed(() => (position.value
    ? { left: `${position.value.x}px`, top: `${position.value.y}px`, right: 'auto' }
    : undefined));
function clampPosition(x, y) {
    const width = 380;
    const height = 420;
    const maxX = Math.max(8, window.innerWidth - width - 8);
    const maxY = Math.max(8, window.innerHeight - height - 8);
    return { x: Math.min(Math.max(8, x), maxX), y: Math.min(Math.max(8, y), maxY) };
}
/** Drag the panel by its header; the position survives page reloads. */
function startDrag(event) {
    if (event.target.closest('button')) {
        return;
    }
    const panel = event.currentTarget.closest('.quiz-chat-float');
    if (!panel) {
        return;
    }
    const rect = panel.getBoundingClientRect();
    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;
    dragging.value = true;
    const move = (moveEvent) => {
        const next = clampPosition(moveEvent.clientX - offsetX, moveEvent.clientY - offsetY);
        position.value = next;
    };
    const up = () => {
        dragging.value = false;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (position.value) {
            window.localStorage.setItem(POSITION_KEY, JSON.stringify(position.value));
        }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
}
onMounted(() => {
    try {
        const saved = window.localStorage.getItem(POSITION_KEY);
        if (saved) {
            const parsed = JSON.parse(saved);
            if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
                position.value = clampPosition(parsed.x, parsed.y);
            }
        }
    }
    catch {
        // A corrupt value only means the default corner is used.
    }
});
const draft = ref('');
const loading = ref(false);
const appealing = ref(false);
const appealAccepted = ref(false);
const chatMessages = ref([]);
const chatHistoryRef = ref(null);
const inputRef = ref(null);
const error = ref('');
/** Focus the composer, used by the quiz page's Tab shortcut. */
function focusInput() {
    inputRef.value?.focus();
}
/**
 * Esc leaves the composer: blur it and let the quiz page put focus back on its
 * own control, so the next Enter advances to the next question.
 */
function handleEscape() {
    inputRef.value?.blur();
    emit('dismiss');
}
const __VLS_exposed = { focusInput };
defineExpose(__VLS_exposed);
watch(() => props.questionIndex, () => {
    chatMessages.value = [];
    draft.value = '';
    error.value = '';
    appealAccepted.value = false;
    appealing.value = false;
});
watch(() => chatMessages.value.length, async () => {
    await nextTick();
    if (!chatHistoryRef.value) {
        return;
    }
    chatHistoryRef.value.scrollTop = chatHistoryRef.value.scrollHeight;
});
async function handleAppeal() {
    if (appealing.value || loading.value) {
        return;
    }
    appealing.value = true;
    error.value = '';
    chatMessages.value = [
        ...chatMessages.value,
        {
            role: 'user',
            content: 'Appeal: I believe my answer should be accepted. Please re-judge it and explain your reasoning.',
        },
    ];
    try {
        const result = await api.appealQuizAnswer(props.sessionId, props.questionId);
        const verdictLine = result.accepted
            ? '**Re-judged: Correct.**'
            : '**Re-judged: Still incorrect.**';
        chatMessages.value = [
            ...chatMessages.value,
            {
                role: 'assistant',
                content: `${verdictLine}\n\n${result.reason}`,
            },
        ];
        if (result.accepted) {
            appealAccepted.value = true;
        }
        emit('appeal-resolved', {
            session: result.session,
            accepted: result.accepted,
        });
    }
    catch (err) {
        error.value = err instanceof Error ? err.message : 'Appeal failed.';
    }
    finally {
        appealing.value = false;
    }
}
async function handleSend() {
    const text = draft.value.trim();
    if (!text || loading.value) {
        return;
    }
    draft.value = '';
    const userMsg = { role: 'user', content: text };
    chatMessages.value = [...chatMessages.value, userMsg];
    loading.value = true;
    error.value = '';
    try {
        let streamedContent = '';
        const assistantMsg = { role: 'assistant', content: '' };
        chatMessages.value = [...chatMessages.value, assistantMsg];
        const assistantIndex = chatMessages.value.length - 1;
        await api.streamQuizQuestionChat({
            messages: chatMessages.value.slice(0, -1).map((m) => ({ role: m.role, content: m.content })),
            word: props.word,
            sentence: props.sentence,
            type: props.type,
            answer: props.answer,
            userResponse: props.userResponse,
            isCorrect: props.isCorrect,
            newMessage: text,
        }, (chunk) => {
            streamedContent += chunk;
            chatMessages.value[assistantIndex] = { ...assistantMsg, content: streamedContent };
        });
    }
    catch (err) {
        error.value = err instanceof Error ? err.message : 'Chat failed.';
        // Remove the empty assistant bubble on error.
        chatMessages.value = chatMessages.value.filter((m) => m.content !== '');
    }
    finally {
        loading.value = false;
    }
}
function renderMarkdown(content) {
    const normalized = escapeHtml(content).replace(/\r\n/g, '\n');
    const codeBlocks = [];
    const withCodeTokens = normalized.replace(/```([a-zA-Z0-9_-]+)?\n([\s\S]*?)```/g, (_match, lang, block) => {
        const token = `@@CODEBLOCK_${codeBlocks.length}@@`;
        const langAttr = lang ? ` data-lang="${lang}"` : '';
        codeBlocks.push(`<pre class="md-pre"${langAttr}><code>${block}</code></pre>`);
        return token;
    });
    const lines = withCodeTokens.split('\n');
    const parts = [];
    let listType = null;
    function closeListIfNeeded() {
        if (!listType) {
            return;
        }
        parts.push(`</${listType}>`);
        listType = null;
    }
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) {
            closeListIfNeeded();
            continue;
        }
        if (/^@@CODEBLOCK_\d+@@$/.test(trimmed)) {
            closeListIfNeeded();
            parts.push(trimmed);
            continue;
        }
        const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
        if (heading) {
            closeListIfNeeded();
            const level = heading[1].length;
            parts.push(`<h${level}>${renderInlineMarkdown(heading[2])}</h${level}>`);
            continue;
        }
        const unordered = trimmed.match(/^[-*+]\s+(.+)$/);
        if (unordered) {
            if (listType !== 'ul') {
                closeListIfNeeded();
                listType = 'ul';
                parts.push('<ul>');
            }
            parts.push(`<li>${renderInlineMarkdown(unordered[1])}</li>`);
            continue;
        }
        const ordered = trimmed.match(/^\d+\.\s+(.+)$/);
        if (ordered) {
            if (listType !== 'ol') {
                closeListIfNeeded();
                listType = 'ol';
                parts.push('<ol>');
            }
            parts.push(`<li>${renderInlineMarkdown(ordered[1])}</li>`);
            continue;
        }
        const quote = trimmed.match(/^>\s?(.+)$/);
        if (quote) {
            closeListIfNeeded();
            parts.push(`<blockquote>${renderInlineMarkdown(quote[1])}</blockquote>`);
            continue;
        }
        closeListIfNeeded();
        parts.push(`<p>${renderInlineMarkdown(trimmed)}</p>`);
    }
    closeListIfNeeded();
    return parts.join('').replace(/@@CODEBLOCK_(\d+)@@/g, (_match, index) => codeBlocks[Number(index)] ?? '');
}
function renderInlineMarkdown(text) {
    return text
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/~~([^~]+)~~/g, '<del>$1</del>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}
function escapeHtml(value) {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll('\'', '&#39;');
}
debugger; /* PartiallyEnd: #3632/scriptSetup.vue */
const __VLS_ctx = {};
let __VLS_components;
let __VLS_directives;
__VLS_asFunctionalElement(__VLS_intrinsicElements.section, __VLS_intrinsicElements.section)({
    ...{ class: "card quiz-chat-card quiz-chat-float" },
    ...{ style: (__VLS_ctx.floatStyle) },
});
__VLS_asFunctionalElement(__VLS_intrinsicElements.div, __VLS_intrinsicElements.div)({
    ...{ onPointerdown: (__VLS_ctx.startDrag) },
    ...{ class: "quiz-chat-float-head" },
});
if (__VLS_ctx.canAppeal && !__VLS_ctx.appealAccepted) {
    __VLS_asFunctionalElement(__VLS_intrinsicElements.button, __VLS_intrinsicElements.button)({
        ...{ onClick: (__VLS_ctx.handleAppeal) },
        ...{ class: "button button-secondary button-tight quiz-chat-appeal" },
        type: "button",
        disabled: (__VLS_ctx.appealing || __VLS_ctx.loading),
        title: "Ask the tutor to re-judge this answer",
    });
    const __VLS_0 = {}.Scale;
    /** @type {[typeof __VLS_components.Scale, ]} */ ;
    // @ts-ignore
    const __VLS_1 = __VLS_asFunctionalComponent(__VLS_0, new __VLS_0({
        size: (14),
    }));
    const __VLS_2 = __VLS_1({
        size: (14),
    }, ...__VLS_functionalComponentArgsRest(__VLS_1));
    (__VLS_ctx.appealing ? 'Reviewing...' : 'Appeal');
}
__VLS_asFunctionalElement(__VLS_intrinsicElements.span, __VLS_intrinsicElements.span)({
    ...{ class: "quiz-chat-float-title" },
});
__VLS_asFunctionalElement(__VLS_intrinsicElements.div, __VLS_intrinsicElements.div)({
    ...{ class: "detail-content" },
});
__VLS_asFunctionalElement(__VLS_intrinsicElements.div, __VLS_intrinsicElements.div)({
    ref: "chatHistoryRef",
    ...{ class: "chat-history quiz-chat-history" },
});
/** @type {typeof __VLS_ctx.chatHistoryRef} */ ;
for (const [msg, index] of __VLS_getVForSourceType((__VLS_ctx.chatMessages))) {
    __VLS_asFunctionalElement(__VLS_intrinsicElements.div, __VLS_intrinsicElements.div)({
        key: (index),
        ...{ class: "chat-bubble" },
        ...{ class: (msg.role) },
    });
    __VLS_asFunctionalElement(__VLS_intrinsicElements.span, __VLS_intrinsicElements.span)({
        ...{ class: "chat-role" },
    });
    (msg.role === 'user' ? 'You' : 'Tutor');
    __VLS_asFunctionalElement(__VLS_intrinsicElements.div)({
        ...{ class: "chat-content markdown-content" },
    });
    __VLS_asFunctionalDirective(__VLS_directives.vHtml)(null, { ...__VLS_directiveBindingRestFields, value: (__VLS_ctx.renderMarkdown(msg.content)) }, null, null);
}
if (__VLS_ctx.chatMessages.length === 0) {
    __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
        ...{ class: "empty-copy" },
    });
}
if (__VLS_ctx.error) {
    __VLS_asFunctionalElement(__VLS_intrinsicElements.p, __VLS_intrinsicElements.p)({
        ...{ class: "error-text" },
    });
    (__VLS_ctx.error);
}
__VLS_asFunctionalElement(__VLS_intrinsicElements.form, __VLS_intrinsicElements.form)({
    ...{ onSubmit: (__VLS_ctx.handleSend) },
    ...{ class: "chat-form" },
});
__VLS_asFunctionalElement(__VLS_intrinsicElements.textarea)({
    ...{ onKeydown: (__VLS_ctx.handleSend) },
    ...{ onKeydown: (__VLS_ctx.handleEscape) },
    ref: "inputRef",
    value: (__VLS_ctx.draft),
    rows: "2",
    placeholder: "Why is this the answer? Explain the grammar... (Tab from the quiz)",
    disabled: (__VLS_ctx.loading),
});
/** @type {typeof __VLS_ctx.inputRef} */ ;
__VLS_asFunctionalElement(__VLS_intrinsicElements.button, __VLS_intrinsicElements.button)({
    ...{ class: "button button-primary" },
    type: "submit",
    disabled: (__VLS_ctx.loading || !__VLS_ctx.draft.trim()),
});
(__VLS_ctx.loading ? 'Thinking...' : 'Ask');
/** @type {__VLS_StyleScopedClasses['card']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-chat-card']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-chat-float']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-chat-float-head']} */ ;
/** @type {__VLS_StyleScopedClasses['button']} */ ;
/** @type {__VLS_StyleScopedClasses['button-secondary']} */ ;
/** @type {__VLS_StyleScopedClasses['button-tight']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-chat-appeal']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-chat-float-title']} */ ;
/** @type {__VLS_StyleScopedClasses['detail-content']} */ ;
/** @type {__VLS_StyleScopedClasses['chat-history']} */ ;
/** @type {__VLS_StyleScopedClasses['quiz-chat-history']} */ ;
/** @type {__VLS_StyleScopedClasses['chat-bubble']} */ ;
/** @type {__VLS_StyleScopedClasses['chat-role']} */ ;
/** @type {__VLS_StyleScopedClasses['chat-content']} */ ;
/** @type {__VLS_StyleScopedClasses['markdown-content']} */ ;
/** @type {__VLS_StyleScopedClasses['empty-copy']} */ ;
/** @type {__VLS_StyleScopedClasses['error-text']} */ ;
/** @type {__VLS_StyleScopedClasses['chat-form']} */ ;
/** @type {__VLS_StyleScopedClasses['button']} */ ;
/** @type {__VLS_StyleScopedClasses['button-primary']} */ ;
var __VLS_dollars;
const __VLS_self = (await import('vue')).defineComponent({
    setup() {
        return {
            Scale: Scale,
            floatStyle: floatStyle,
            startDrag: startDrag,
            draft: draft,
            loading: loading,
            appealing: appealing,
            appealAccepted: appealAccepted,
            chatMessages: chatMessages,
            chatHistoryRef: chatHistoryRef,
            inputRef: inputRef,
            error: error,
            handleEscape: handleEscape,
            handleAppeal: handleAppeal,
            handleSend: handleSend,
            renderMarkdown: renderMarkdown,
        };
    },
    __typeEmits: {},
    __typeProps: {},
});
export default (await import('vue')).defineComponent({
    setup() {
        return {
            ...__VLS_exposed,
        };
    },
    __typeEmits: {},
    __typeProps: {},
});
; /* PartiallyEnd: #4569/main.vue */
