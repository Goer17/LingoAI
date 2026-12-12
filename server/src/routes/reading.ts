import { Router } from 'express';
import { z } from 'zod';
import {
  appendReadingChat,
  clearReadingChat,
  createReadingArticle,
  createReadingCategory,
  createReadingMark,
  deleteReadingArticle,
  deleteReadingCategory,
  deleteReadingMark,
  getReadingArticleBundle,
  listReadingArticleSummaries,
  listReadingCategories,
  resegmentReadingArticle,
  resolveReadingCitations,
  streamReadingReply,
  updateReadingMarkNote,
} from '../services/readingService.js';
import type { ReadingArticle } from '../types/models.js';
import { found, handle, parseBody } from '../utils/http.js';
import { deltaSender, streamSse } from '../utils/sse.js';

const categorySchema = z.object({ name: z.string().trim().min(1).max(80) });
const articleSchema = z.object({
  categoryId: z.string().max(200).optional(),
  title: z.string().trim().min(1).max(300),
  content: z.string().trim().min(40).max(200_000),
});
const markSchema = z.object({
  kind: z.enum(['highlight', 'underline']),
  paragraphIndex: z.number().int().positive(),
  startOffset: z.number().int().min(0),
  endOffset: z.number().int().min(0),
});
const noteSchema = z.object({ note: z.string().max(4000) });
const chatSchema = z.object({
  message: z.string().trim().min(1).max(8000),
  citations: z.array(z.object({ markId: z.string().min(1) })).max(24).optional(),
});

const ARTICLE_NOT_FOUND = 'Article not found.';
const MARK_NOT_FOUND = 'Mark not found.';

function chatState(article: ReadingArticle) {
  return { id: article.id, updatedAt: article.updatedAt, chatHistory: article.chatHistory };
}

export const readingRouter = Router();

readingRouter.get('/categories', handle(() => listReadingCategories()));

readingRouter.post('/categories', handle((req) => {
  const { name } = parseBody(categorySchema, req.body, 'Category name is required.');
  return createReadingCategory(name);
}));

readingRouter.post('/categories/:id/delete', handle((req) => {
  deleteReadingCategory(req.params.id);
  return { removed: true };
}));

readingRouter.get('/articles', handle((req) => (
  listReadingArticleSummaries(typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined)
)));

readingRouter.post('/articles', handle((req) => {
  const { categoryId, title, content } = parseBody(articleSchema, req.body, 'Title and content are required.');
  return createReadingArticle({ categoryId: categoryId ?? '', title, content });
}));

readingRouter.get('/articles/:id', handle((req) => found(getReadingArticleBundle(req.params.id), ARTICLE_NOT_FOUND)));

readingRouter.post('/articles/:id/resegment', handle(async (req) => (
  found(await resegmentReadingArticle(req.params.id), ARTICLE_NOT_FOUND)
)));

readingRouter.post('/articles/:id/delete', handle((req) => {
  found(deleteReadingArticle(req.params.id) || null, ARTICLE_NOT_FOUND);
  return { removed: true };
}));

readingRouter.post('/articles/:id/marks', handle((req) => {
  const mark = parseBody(markSchema, req.body, 'Invalid mark range.');
  return createReadingMark({ articleId: req.params.id, ...mark });
}));

readingRouter.post('/marks/:id/note', handle((req) => {
  const { note } = parseBody(noteSchema, req.body, 'Invalid note.');
  return found(updateReadingMarkNote(req.params.id, note), MARK_NOT_FOUND);
}));

readingRouter.post('/marks/:id/delete', handle((req) => {
  found(deleteReadingMark(req.params.id) || null, MARK_NOT_FOUND);
  return { removed: true };
}));

/** Article chat: optional `citations` frame, `delta` frames, then `done` with the stored history. */
readingRouter.post('/articles/:id/chat/stream', handle(async (req, res) => {
  const { message, citations: requested } = parseBody(chatSchema, req.body, 'Message is required.');
  const { article } = found(getReadingArticleBundle(req.params.id), ARTICLE_NOT_FOUND);
  const citations = resolveReadingCitations(article.id, requested);
  const withQuestion = found(appendReadingChat(article.id, 'user', message, citations), ARTICLE_NOT_FOUND);

  await streamSse(res, async (send) => {
    if (citations.length > 0) {
      send({ type: 'citations', citations });
    }
    const reply = await streamReadingReply({ article: withQuestion, question: message, citations, onDelta: deltaSender(send) });
    const updated = appendReadingChat(article.id, 'assistant', reply);
    return { article: updated ? chatState(updated) : null };
  }, 'Reading chat failed.');
}));

readingRouter.post('/articles/:id/chat/clear', handle((req) => chatState(found(clearReadingChat(req.params.id), ARTICLE_NOT_FOUND))));
