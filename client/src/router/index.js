import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import AppLayout from '@/layouts/AppLayout.vue';
import LoginPage from '@/pages/LoginPage.vue';
import SettingPage from '@/pages/SettingPage.vue';
import VocabularyPage from '@/pages/VocabularyPage.vue';
import QuizPage from '@/pages/QuizPage.vue';
import TasksPage from '@/pages/TasksPage.vue';
import TutorPage from '@/pages/TutorPage.vue';
import ListeningPage from '@/pages/ListeningPage.vue';
import ReadingPage from '@/pages/ReadingPage.vue';
import WritingPage from '@/pages/WritingPage.vue';
import ExpressionPracticeRedirect from '@/pages/ExpressionPracticeRedirect.vue';
const router = createRouter({
    history: createWebHistory(),
    routes: [
        {
            path: '/login',
            name: 'login',
            component: LoginPage,
        },
        {
            path: '/',
            component: AppLayout,
            children: [
                {
                    path: '',
                    redirect: '/vocabulary',
                },
                {
                    path: 'vocabulary',
                    name: 'vocabulary',
                    component: VocabularyPage,
                },
                {
                    path: 'listening',
                    name: 'listening',
                    component: ListeningPage,
                },
                {
                    path: 'reading',
                    name: 'reading',
                    component: ReadingPage,
                },
                {
                    path: 'writing',
                    name: 'writing',
                    component: WritingPage,
                },
                {
                    // Practice lives in /quiz now; this keeps old links working.
                    path: 'expression-practice/:taskId',
                    name: 'expression-practice',
                    component: ExpressionPracticeRedirect,
                },
                {
                    path: 'setting',
                    name: 'setting',
                    component: SettingPage,
                },
                {
                    path: 'tutor',
                    name: 'tutor',
                    component: TutorPage,
                },
                {
                    path: 'tasks',
                    name: 'tasks',
                    component: TasksPage,
                },
            ],
        },
        {
            path: '/quiz/:id',
            name: 'quiz',
            component: QuizPage,
            meta: { requiresAuth: true, hideLayout: true },
        },
    ],
});
router.beforeEach((to) => {
    const auth = useAuthStore();
    const requiresAuth = to.name !== 'login';
    if (requiresAuth && !auth.isAuthenticated) {
        return { name: 'login', query: { redirect: to.fullPath } };
    }
    if (to.name === 'login' && auth.isAuthenticated) {
        return { name: 'vocabulary' };
    }
    return true;
});
export default router;
