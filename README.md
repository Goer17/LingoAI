# LingoAI

A single-user full-stack English learning app: look up words, build a vocabulary notebook, practise listening and reading, write Markdown grammar/topic notes, drill Chinese→English translation, and chat with a tool-using AI tutor.

## Features

- **Search & autocomplete** — instant prefix suggestions for words and phrases, backed by AI definitions, examples, derivatives, and bundled IPA transcriptions
- **Pronunciation** — offline voice recordings for common words, with AI text-to-speech fallback and example sentence illustrations
- **Vocabulary notebook** — save words, write personal notes, ask word-level tutor questions, and track familiarity automatically
- **Listening practice** — organize sentences by topic, practise progressive masked fill-in drills, and edit sentences in place
- **Reading workspace** — paste articles for AI paragraph segmentation, highlight/underline passages with sticky notes, and quote marks in article chat
- **Expression notes & drills** — write Markdown notes for grammar and topics, then practise through AI-graded Chinese→English translation quizzes
- **Learning tasks & mistake review** — background quiz generation with live progress, learner answer appeals, daily auto-quizzes, and a mistake notebook
- **Tutor agent** — persistent chat sessions with a tool-calling tutor that can inspect and update your notebooks or start quizzes

## Quick Start

Requires **Node.js 24+**.

```bash
# 1. Install dependencies
npm install

# 2. Generate an access token (first run only)
openssl rand -base64 24 | tr -d '\n' > .token

# 3. Start the dev environment (frontend :5173, backend :3000)
npm run dev
```

Open `http://localhost:5173` and log in with the token from `.token`, then configure your language, audio, and image models on the **Setting** page.

## Production

```bash
npm run build   # typecheck and build client + server
npm run start   # run the production server on :3000
```

Optional env vars: `HOST`, `PORT`, `CLIENT_ORIGIN`, `DATABASE_PATH`, `AUDIO_DIRECTORY`, `IMAGE_DIRECTORY`.

## Docs

- `AGENTS.md` / `DEV.md` — architecture and development conventions
- `UPDATE.md` — production update and deployment flow
