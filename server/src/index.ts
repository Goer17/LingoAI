import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { env } from './config/env.js';
import { requireAccessToken } from './middleware/auth.js';
import { authRouter } from './routes/auth.js';
import { listeningRouter } from './routes/listening.js';
import { mediaRouter } from './routes/media.js';
import { quizRouter } from './routes/quiz.js';
import { readingRouter } from './routes/reading.js';
import { settingsRouter } from './routes/settings.js';
import { tasksRouter } from './routes/tasks.js';
import { tutorRouter } from './routes/tutor.js';
import { vocabularyRouter } from './routes/vocabulary.js';
import { writingRouter } from './routes/writing.js';
import { healMissingImages } from './services/autoImageService.js';
import { startDailyQuizScheduler } from './services/dailyQuizService.js';
import { errorHandler, errorMessage, fail, ok } from './utils/http.js';

const app = express();

app.use(cors({ origin: env.clientOrigin, credentials: true }));
app.use(express.json({ limit: '4mb' }));
app.use('/api/media', express.static(env.audioDirectory), express.static(env.imageDirectory));
app.use('/api', requireAccessToken);

app.get('/api/health', (_req, res) => ok(res, { status: 'ok' }));
app.use('/api/auth', authRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/vocabulary', vocabularyRouter);
app.use('/api/listening', listeningRouter);
app.use('/api/tasks', tasksRouter);
app.use('/api/quiz', quizRouter);
app.use('/api/writing', writingRouter);
app.use('/api/reading', readingRouter);
app.use('/api/tutor', tutorRouter);
app.use('/api', mediaRouter);
app.use('/api', (_req, res) => fail(res, 404, 'Not found.'));
app.use(errorHandler);

const clientIndexPath = path.join(env.clientDistPath, 'index.html');
if (fs.existsSync(clientIndexPath)) {
  app.use(express.static(env.clientDistPath));
  app.get('*', (_req, res) => res.sendFile(clientIndexPath));
}

app.listen(env.port, env.host, () => {
  console.log(`LingoAI server listening on http://${env.host}:${env.port}`);

  // A restart drops the in-memory image queue: re-queue missing example images.
  setTimeout(() => {
    try {
      const queued = healMissingImages();
      if (queued > 0) {
        console.log(`[auto-image] healing pass re-queued ${queued} example image(s)`);
      }
    } catch (error) {
      console.error('[auto-image] healing pass failed:', errorMessage(error, String(error)));
    }
  }, 2000);

  startDailyQuizScheduler();
});
