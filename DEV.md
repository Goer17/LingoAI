# Development Guide

## Goals

Preserve these properties when extending LingoAI:

- clear frontend/backend separation
- consistent `{ success, data }` / `{ success, error }` API contracts
- model provider isolation under `server/src/services/ai/`
- persistence behind `server/src/db/repositories.ts`
- isolated per-domain Pinia stores on the client

## Architecture

### Frontend (`client/src`)

- `pages/`: route-level screens (`*Page.vue`)
- `components/`: reusable UI blocks
- `stores/`: isolated Pinia stores (`auth`, `settings`, `vocabulary`, `exampleImages`, `listening`, `tasks`, `quiz`, `writing`, `reading`, `confirm`)
- `services/`: `http.ts` (axios + unwrap), `sse.ts` (SSE reader), and `api.ts` (all backend calls)
- `utils/`: shared helpers (`audio.ts`, `chat.ts`, `markdown.ts`, `feedbackSound.ts`)
- `types/`: frontend domain & API types

### Backend (`server/src`)

- `routes/`: domain routers (`auth`, `settings`, `vocabulary`, `listening`, `tasks`, `quiz`, `writing`, `reading`, `tutor`, `media`)
- `services/ai/`: OpenAI-compatible & DashScope gateways (`modelChain`, `llm`, `speech`, `image`, `modelTest`)
- `services/`: application & domain logic (`*Service.ts`)
- `db/`: SQLite connection/schema (`database.ts`) and typed repositories (`repositories.ts`)
- `prompts/`: pure LLM prompt builders (`create*Prompt`)
- `middleware/`: `x-access-token` authentication (`auth.ts`)
- `utils/`: `http.ts` (`AppError`, `handle`, `parseBody`, `found`), `sse.ts`, `text.ts`, `id.ts`, `quizSelection.ts`

## Persistence Rules

SQLite (`server/data/lingoai.sqlite`) is the source of truth for feature data.

When adding storage:

1. add `CREATE TABLE IF NOT EXISTS` (and indexes) in `server/src/db/database.ts`
2. add a repository in `server/src/db/repositories.ts` (use `payloadRepository` when storing nested domain objects in `payload_json`)
3. keep new fields backward-compatible with existing rows

## API & AI Rules

- Validate request bodies in routes with `zod` via `parseBody()`.
- Throw `AppError(message, status)` for domain/not-found errors rather than repeating manual `try/catch` boilerplate in routes.
- Use `streamSse()` for streaming endpoints; do not add duplicate non-streaming chat routes.
- Put prompt text in `server/src/prompts/` and validate structured JSON model outputs with `zod` in `server/src/services/ai/llm.ts`.
- Never expose raw API keys to the client (`settingsService.getRedactedSettings()` masks them).

## Verification

1. `npm run typecheck`
2. `npm run build`
3. `npm run dev` — log in with `.token` and test the touched flow end to end
