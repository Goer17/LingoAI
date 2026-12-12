# CLAUDE.md

This file provides guidance to coding agents working in this repository.

## What This Is

LingoAI is a single-user, token-authenticated full-stack English learning app: vocabulary lookup & notebook, listening sentence practice, AI-segmented reading workspace, Markdown grammar/topic expression notes with Chinese→English translation drills, background quiz generation, mistake reviews, and a tool-calling tutor agent.

## Commands

```bash
npm install                        # install all workspace deps
npm run dev                        # run client (:5173) + server (:3000) together
npm run typecheck                  # typecheck client (vue-tsc) + server (tsc)
npm run build                      # build both workspaces (client then server)
npm run start                      # start production server from server/dist
npm run dev --workspace client     # frontend only
npm run dev --workspace server     # backend only (tsx watch)
```

No automated test suite exists. Verify changes with `npm run typecheck`, `npm run build`, and end-to-end checks against a running server.

**Branch discipline:** Before starting development or deployment work, make sure you are on `deploy` (`git switch deploy`). Follow `UPDATE.md` for production deployment, and prefix `git push` with `GIT_SSH_COMMAND="ssh -v"`.

## Architecture

**Monorepo** with npm workspaces: `client/` (Vue 3 + Vite + Pinia) and `server/` (Express + TypeScript + `node:sqlite`). Node 24+.

### Backend (`server/src/`)

Request flow: **route → service → repository → SQLite** (`DatabaseSync`).

- `routes/` — Domain-aligned HTTP routers (`auth`, `settings`, `vocabulary`, `listening`, `tasks`, `quiz`, `writing`, `reading`, `tutor`, `media`). Validate inputs with `zod` via `parseBody()`, wrap handlers with `handle()`, and throw `AppError(message, status)` for HTTP errors handled centrally by `errorHandler` (`utils/http.ts`). SSE endpoints use `streamSse()` (`utils/sse.ts`).
- `services/ai/` — Model gateways isolated by capability:
  - `modelChain.ts` — Priority fallback runner (`runModelChain`), OpenAI client factory, and DashScope native HTTP helpers.
  - `llm.ts` — Structured JSON calls (`zod`-validated), free-form chat (`completeChat`, `streamChat`), and tool-calling agent streaming (`streamAgentCompletion`).
  - `speech.ts` — TTS synthesis across OpenAI-compatible `/audio/speech` and DashScope `SpeechSynthesizer`.
  - `image.ts` — Illustration generation across OpenAI-compatible `/images/generations` and DashScope `multimodal-generation`.
  - `modelTest.ts` — Single-entry connectivity smoke test for Settings.
- `services/` — Domain logic (`vocabularyService`, `listeningService`, `dictionaryService`, `quizService`, `quizGenerationService`, `quizGradingService`, `taskService`, `mistakeService`, `writingService`, `expressionPracticeService`, `readingService`, `tutorService`, `tutorTools`, `audioService`, `imageService`, `autoImageService`, `dailyQuizService`, `settingsService`).
- `db/database.ts` — Canonical SQLite schema (`CREATE TABLE IF NOT EXISTS`).
- `db/repositories.ts` — Typed persistence built on a shared `payloadRepository` helper (`payload_json` TEXT column + indexed columns).
- `prompts/` — Pure prompt builders (`create*Prompt`). Keep prompt copy out of routes and services.
- `middleware/auth.ts` — Token check via `x-access-token` against `.token`. Public paths under `/api`: `/auth/login`, `/health`, `/media/*`.

### Audio Resolution Chain (`common → tts`)

Word pronunciation resolves offline recordings before TTS:

1. **Common clip** — exact match in `server/data/audio/common/{word}.mp3` (Youdao corpus; word list & IPA in `server/src/data/`, downloaded via `server/scripts/`).
2. **TTS** — synthesized via the configured audio model chain and cached on disk.

### Frontend (`client/src/`)

- `pages/` — Route-level screens (`*Page.vue`).
- `components/` — Reusable UI (`WordDetailPanel`, `SentenceDetailPanel`, `SearchBar`, `SearchResultCard`, `QuizCard`, `QuizChatBox`, `MarkdownRichEditor`, `ReadingMarkCard`, `ConfirmDialog`, etc.).
- `stores/` — Isolated Pinia stores per domain: `auth`, `settings`, `vocabulary`, `exampleImages`, `listening`, `tasks`, `quiz`, `writing`, `reading`, `confirm`.
- `services/api.ts` — All REST & SSE backend calls (`http.ts` axios wrapper + `sse.ts` `postStream`/`postTextStream`).
- `utils/` — `audio.ts` (playback & TTS cache), `chat.ts` (optimistic streaming chat helper), `markdown.ts` (`markdown-it` renderer), `feedbackSound.ts`.

### Key Data Domains & Routes

| Domain | Backend service(s) | SQLite table(s) | Route prefix |
|---|---|---|---|
| Auth & Settings | `settingsService`, `ai/modelTest` | `settings`, `app_meta` | `/api/auth`, `/api/settings` |
| Vocabulary | `vocabularyService`, `dictionaryService` | `vocabulary_entries` | `/api/vocabulary` |
| Listening | `listeningService` | `listening_groups`, `listening_entries` | `/api/listening` |
| Learning Tasks & Mistakes | `taskService`, `mistakeService`, `quizGenerationService`, `expressionPracticeService` | `learning_tasks`, `mistake_entries`, `expression_rounds` | `/api/tasks` |
| Quizzes | `quizService`, `quizGradingService`, `fillBlankService` | `quiz_sessions`, `quiz_answer_aliases` | `/api/quiz` |
| Expression Notes | `writingService` | `writing_topics` | `/api/writing` |
| Reading | `readingService` | `reading_categories`, `reading_articles`, `reading_marks` | `/api/reading` |
| Tutor Agent | `tutorService`, `tutorTools` | `tutor_sessions`, `tutor_messages` | `/api/tutor` |
| Generated Media | `audioService`, `imageService`, `autoImageService` | `sentence_images` (+ `server/data/audio`, `images`) | `/api/speech`, `/api/images`, `/api/media` |

## Conventions

- API responses always use `{ success: true, data }` or `{ success: false, error: { message } }`.
- Streaming chat endpoints are SSE-only (`*/stream`), emitting `data: {"type":"delta","content":"..."}` (plus feature frames such as `thinking`, `tool`, `citations`), ending with `done` or `error`.
- Deletes use `POST /:id/delete`.
- IDs are generated via `utils/id.ts` (`createId(prefix)`).
- Frontend and backend types stay aligned by shape without cross-workspace imports.
- UI copy is English; visual style is restrained gray/white monospace; Chinese translations stay hidden by default where supported.
