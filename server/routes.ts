// REST API for the teacher dashboard, editor and reports.
import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import type { Db } from './db.ts';
import type { LiveManager } from './live.ts';
import { checkPassword, clearCookie, isAuthed, issueCookie, issueSocketToken, requireAuth } from './auth.ts';
import { rank } from './scoring.ts';
import { publicRoutes, teacherPublicRoutes } from './public.ts';
import { MAX_IMPORT_CHARS, aiEnabled, importPlain, importWithAi } from './quizImport.ts';
import { aggregate } from '../shared/answers.ts';
import { BUZZ_SECONDS, DEFAULT_BUZZ_SECONDS, buzzEntries, turnOrder, type BuzzState } from '../shared/buzzer.ts';
import {
  DEFAULT_POINTS,
  DEFAULT_THEME,
  MAX_IMAGE_CHARS,
  POINT_CHOICES,
  THEME_IDS,
  TIMER_CHOICES,
  isInteractive,
  isQuiz,
  isScored,
  type AnswerValue,
  type Folder,
  type Presentation,
  type PresentationSummary,
  type SessionResults,
  type SessionSummary,
  type Slide,
  type SlideType,
  type ThemeId,
} from '../shared/types.ts';

const cleanTheme = (t: unknown): ThemeId => (THEME_IDS.includes(t as ThemeId) ? (t as ThemeId) : DEFAULT_THEME);
const themeOf = (row: unknown): ThemeId => cleanTheme((row as { id?: unknown } | null)?.id);

const TYPES: SlideType[] = ['mcq', 'ynm', 'scale', 'rank', 'quiz', 'tf', 'type', 'buzz', 'draw', 'heading', 'image'];
const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const isImageUrl = (u: string) => /^https:\/\/\S+$/.test(u) || /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(u);

/** Validates and normalises slides coming from the editor. */
export function cleanSlides(input: unknown): Slide[] | null {
  if (!Array.isArray(input) || input.length > 200) return null;
  const out: Slide[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const type = r.type as SlideType;
    if (!TYPES.includes(type)) return null;
    let options = Array.isArray(r.options) ? r.options.map((o) => clean(o, 120)) : [];
    if (type === 'ynm') options = ['Yes', 'No', 'Maybe'];
    else if (type === 'tf') options = ['True', 'False'];
    else if (type === 'heading' || type === 'image' || type === 'type' || type === 'buzz' || type === 'draw') options = [];
    else if (type === 'scale') options = options.slice(0, 6);
    else options = options.slice(0, 8);
    const slide: Slide = {
      id: typeof r.id === 'string' && r.id.length <= 64 ? r.id : crypto.randomUUID(),
      type,
      question: clean(r.question, 300),
      options,
      timer: isInteractive(type) && type !== 'buzz' && TIMER_CHOICES.includes(Number(r.timer)) ? Number(r.timer) : 0,
    };
    if (type === 'heading') slide.body = clean(r.body, 1000);
    if (type === 'quiz' || type === 'tf') {
      const c = Number(r.correct);
      slide.correct = Number.isInteger(c) && c >= 0 && c < options.length ? c : 0;
    }
    if (type === 'quiz' && r.multi === true) {
      const raw = Array.isArray(r.corrects) ? r.corrects.map(Number) : [];
      const corrects = [...new Set(raw.filter((c) => Number.isInteger(c) && c >= 0 && c < options.length))].sort((a, b) => a - b);
      slide.multi = true;
      slide.corrects = corrects.length ? corrects : [slide.correct ?? 0];
      slide.correct = slide.corrects[0];
    }
    if (type === 'mcq' && r.correct !== undefined && r.correct !== null) {
      const c = Number(r.correct);
      if (Number.isInteger(c) && c >= 0 && c < options.length) slide.correct = c;
    }
    if (type === 'rank' && r.graded === true) slide.graded = true;
    if (isScored(slide) && typeof r.explanation === 'string' && r.explanation.trim()) slide.explanation = clean(r.explanation, 240);
    if (type === 'type' || type === 'buzz') {
      const acc = Array.isArray(r.accepted) ? r.accepted.map((a) => clean(a, 60)) : [];
      slide.accepted = (acc.length ? acc : ['']).slice(0, 8);
    }
    if (type === 'buzz') {
      if (BUZZ_SECONDS.includes(Number(r.answerTime)) && Number(r.answerTime) !== DEFAULT_BUZZ_SECONDS) slide.answerTime = Number(r.answerTime);
      if (r.answerBy === 'phone') slide.answerBy = 'phone';
      if (r.afterWrong === 'again') slide.afterWrong = 'again';
      if (r.wrongCost === 'half' || r.wrongCost === 'all') slide.wrongCost = r.wrongCost;
      if (r.winnerSitsOut === true) slide.winnerSitsOut = true;
    }
    if (type === 'scale') {
      slide.scaleMax = Number(r.scaleMax) === 10 ? 10 : 5;
      const l = Array.isArray(r.scaleLabels) ? r.scaleLabels : [];
      slide.scaleLabels = [clean(l[0], 40), clean(l[1], 40)];
    }
    if (type === 'image') {
      const u = clean(r.imageUrl, MAX_IMAGE_CHARS);
      slide.imageUrl = isImageUrl(u) ? u : '';
    }
    if (type === 'mcq' || type === 'ynm' || type === 'quiz' || type === 'tf') slide.chart = r.chart === 'dots' ? 'dots' : 'bars';
    if (isScored(slide)) {
      if (type !== 'buzz') slide.speedBonus = r.speedBonus !== false;
      if (POINT_CHOICES.includes(Number(r.points)) && Number(r.points) !== DEFAULT_POINTS) slide.points = Number(r.points);
    }
    out.push(slide);
  }
  return out;
}

export function apiRouter(db: Db, live: LiveManager) {
  const r = express.Router();
  r.use(express.json({ limit: '12mb' })); // decks can hold uploaded images

  // ----- Auth -----
  const attempts = new Map<string, { n: number; until: number }>();
  r.post('/login', (req: Request, res: Response) => {
    const ip = req.ip ?? 'unknown';
    const a = attempts.get(ip);
    if (a && a.until > Date.now()) return res.status(429).json({ error: 'Too many attempts. Wait a minute.' });
    if (!checkPassword(req.body?.password)) {
      const n = (a?.n ?? 0) + 1;
      attempts.set(ip, { n, until: n >= 5 ? Date.now() + 60_000 : 0 });
      return res.status(401).json({ error: 'Wrong password' });
    }
    attempts.delete(ip);
    issueCookie(res);
    res.json({ ok: true });
  });
  r.post('/logout', (_req, res) => {
    clearCookie(res);
    res.json({ ok: true });
  });
  r.get('/me', (req, res) => res.json({ authed: isAuthed(req.headers.cookie) }));

  // ----- Public: join lookup -----
  r.get('/join/:code', async (req, res) => {
    const found = await live.lookupCode(req.params.code);
    if (!found) return res.status(404).json({ error: 'No session with that code.' });
    res.json(found.status);
  });

  // A student's sketch, served as PNG (ids are unguessable UUIDs).
  r.get('/sessions/:id/sketch/:slideId/:participantId', async (req, res) => {
    const rows = await db.query<{ value: string }>(
      'SELECT value FROM responses WHERE session_id = $1 AND slide_id = $2 AND participant_id = $3',
      [req.params.id, req.params.slideId, req.params.participantId],
    );
    const m = /^data:image\/png;base64,(.+)$/.exec(String(rows[0]?.value ?? ''));
    if (!m) return res.status(404).end();
    res.set('Cache-Control', 'public, max-age=86400, immutable').type('image/png').send(Buffer.from(m[1], 'base64'));
  });

  publicRoutes(r, db);

  // Everything below needs the teacher to be logged in.
  r.use(requireAuth);
  teacherPublicRoutes(r, db);

  r.get('/socket-token', (_req, res) => res.json({ token: issueSocketToken() }));

  // ----- Presentations -----
  r.get('/presentations', async (_req, res) => {
    const rows = await db.query<{ id: string; title: string; folder_id: string | null; slide_count: number; updated_at: Date; session_count: number; first_type: SlideType | null; first_question: string | null; types: SlideType[] | null; theme: unknown; is_public: boolean }>(
      `SELECT p.id, p.title, p.folder_id, p.theme, p.is_public, jsonb_array_length(p.slides)::int AS slide_count, p.updated_at,
              p.slides->0->>'type' AS first_type, p.slides->0->>'question' AS first_question,
              (SELECT array_agg(sl->>'type') FROM jsonb_array_elements(p.slides) sl) AS types,
              (SELECT count(*)::int FROM sessions s WHERE s.presentation_id = p.id) AS session_count
       FROM presentations p ORDER BY p.updated_at DESC`,
    );
    const out: PresentationSummary[] = rows.map((x) => ({
      id: x.id,
      title: x.title,
      folderId: x.folder_id,
      slideCount: x.slide_count,
      updatedAt: iso(x.updated_at)!,
      sessionCount: x.session_count,
      firstSlide: x.first_type ? { type: x.first_type, question: x.first_question ?? '' } : null,
      types: x.types ?? [],
      isPublic: x.is_public,
      theme: themeOf(x.theme),
    }));
    res.json(out);
  });

  r.post('/presentations', async (req, res) => {
    const id = crypto.randomUUID();
    const title = (typeof req.body?.title === 'string' && req.body.title.trim().slice(0, 120)) || 'Untitled presentation';
    const slides = cleanSlides(req.body?.slides ?? []) ?? [];
    const folderId = typeof req.body?.folderId === 'string' ? req.body.folderId : null;
    await db.query(
      `INSERT INTO presentations (id, title, slides, folder_id, theme)
       VALUES ($1, $2, $3::jsonb, (SELECT id FROM folders WHERE id = $4), $5::jsonb)`,
      [id, title, JSON.stringify(slides), folderId, JSON.stringify({ id: cleanTheme(req.body?.theme) })],
    );
    res.status(201).json({ id });
  });

  /** Whether pasted-quiz import uses Claude (needs ANTHROPIC_API_KEY on the server). */
  r.get('/import/status', (_req, res) => res.json({ ai: aiEnabled() }));

  /** Turn pasted questions, options and answers into slides. Nothing is saved; the client creates or extends a deck. */
  r.post('/import', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) return res.status(400).json({ error: 'Paste some questions first' });
    if (text.length > MAX_IMPORT_CHARS) return res.status(400).json({ error: `Keep it under ${MAX_IMPORT_CHARS.toLocaleString()} characters` });
    try {
      const out = aiEnabled() ? await importWithAi(text) : importPlain(text);
      const slides = cleanSlides(out.slides) ?? [];
      if (!slides.length) return res.status(422).json({ error: 'No questions found. Put each question on its own line with its options beneath it and an "Answer:" line.' });
      res.json({ title: out.title.slice(0, 120), slides, ai: aiEnabled() });
    } catch (e) {
      console.error('import failed', e);
      res.status(502).json({ error: e instanceof Error ? e.message : 'Import failed' });
    }
  });

  r.post('/presentations/:id/duplicate', async (req, res) => {
    const rows = await db.query<{ title: string; slides: Slide[]; folder_id: string | null; theme: unknown }>(
      'SELECT title, slides, folder_id, theme FROM presentations WHERE id = $1',
      [req.params.id],
    );
    const p = rows[0];
    if (!p) return res.status(404).json({ error: 'Not found' });
    const id = crypto.randomUUID();
    const slides = p.slides.map((sl) => ({ ...sl, id: crypto.randomUUID() }));
    await db.query('INSERT INTO presentations (id, title, slides, folder_id, theme) VALUES ($1, $2, $3::jsonb, $4, $5::jsonb)', [
      id,
      `${p.title} (copy)`.slice(0, 120),
      JSON.stringify(slides),
      p.folder_id,
      JSON.stringify(p.theme ?? {}),
    ]);
    res.status(201).json({ id });
  });

  r.patch('/presentations/:id', async (req, res) => {
    // Move to a folder (null = no folder).
    const folderId = req.body?.folderId;
    if (folderId !== null && typeof folderId !== 'string') return res.status(400).json({ error: 'folderId required' });
    const rows = await db.query(
      `UPDATE presentations SET folder_id = (SELECT id FROM folders WHERE id = $2) WHERE id = $1 RETURNING id`,
      [req.params.id, folderId],
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  });

  // ----- Folders -----
  r.get('/folders', async (_req, res) => {
    res.json(await db.query<Folder>('SELECT id, name FROM folders ORDER BY lower(name)'));
  });
  r.post('/folders', async (req, res) => {
    const name = clean(req.body?.name, 60).trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    const id = crypto.randomUUID();
    await db.query('INSERT INTO folders (id, name) VALUES ($1, $2)', [id, name]);
    res.status(201).json({ id, name });
  });
  r.patch('/folders/:id', async (req, res) => {
    const name = clean(req.body?.name, 60).trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    await db.query('UPDATE folders SET name = $2 WHERE id = $1', [req.params.id, name]);
    res.json({ ok: true });
  });
  r.delete('/folders/:id', async (req, res) => {
    // Presentations inside move back to "All" (folder_id ON DELETE SET NULL).
    await db.query('DELETE FROM folders WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  });

  r.get('/presentations/:id', async (req, res) => {
    const rows = await db.query<{ id: string; title: string; folder_id: string | null; slides: Slide[]; updated_at: Date; theme: unknown }>(
      'SELECT id, title, folder_id, slides, updated_at, theme FROM presentations WHERE id = $1',
      [req.params.id],
    );
    const p = rows[0];
    if (!p) return res.status(404).json({ error: 'Not found' });
    const out: Presentation = { id: p.id, title: p.title, folderId: p.folder_id, theme: themeOf(p.theme), slides: p.slides, updatedAt: iso(p.updated_at)! };
    res.json(out);
  });

  r.put('/presentations/:id', async (req, res) => {
    const slides = cleanSlides(req.body?.slides);
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) || 'Untitled presentation' : null;
    if (!slides || !title) return res.status(400).json({ error: 'Invalid presentation' });
    const rows = await db.query(
      'UPDATE presentations SET title = $2, slides = $3::jsonb, theme = $4::jsonb, updated_at = now() WHERE id = $1 RETURNING id',
      [req.params.id, title, JSON.stringify(slides), JSON.stringify({ id: cleanTheme(req.body?.theme) })],
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  });

  // Join code, link validity; the teacher can extend it from the Share panel.
  r.get('/presentations/:id/share', async (req, res) => {
    try {
      res.json(await live.ensureJoinCode(req.params.id));
    } catch {
      res.status(404).json({ error: 'Not found' });
    }
  });
  r.post('/presentations/:id/share', async (req, res) => {
    const days = Number(req.body?.extendDays);
    if (![2, 7, 14].includes(days)) return res.status(400).json({ error: 'extendDays must be 2, 7 or 14' });
    try {
      res.json(await live.ensureJoinCode(req.params.id, days));
    } catch {
      res.status(404).json({ error: 'Not found' });
    }
  });

  r.delete('/presentations/:id', async (req, res) => {
    await db.query('DELETE FROM presentations WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  });

  // ----- Sessions -----
  r.post('/presentations/:id/sessions', async (req, res) => {
    const out = await live.createSession(req.params.id);
    if (!out) return res.status(404).json({ error: 'Presentation not found' });
    res.status(201).json(out);
  });

  r.get('/sessions', async (req, res) => {
    const pid = typeof req.query.presentationId === 'string' ? req.query.presentationId : null;
    const rows = await db.query<{
      id: string;
      presentation_id: string;
      title: string;
      join_code: string;
      started_at: Date;
      ended_at: Date | null;
      participants: number;
    }>(
      `SELECT s.id, s.presentation_id, s.title, s.join_code, s.started_at, s.ended_at,
              (SELECT count(*)::int FROM participants p WHERE p.session_id = s.id AND NOT p.kicked) AS participants
       FROM sessions s ${pid ? 'WHERE s.presentation_id = $1' : ''}
       ORDER BY s.started_at DESC LIMIT 100`,
      pid ? [pid] : [],
    );
    const out: SessionSummary[] = rows.map((x) => ({
      id: x.id,
      presentationId: x.presentation_id,
      title: x.title,
      code: x.join_code,
      startedAt: iso(x.started_at)!,
      endedAt: iso(x.ended_at),
      participants: x.participants,
    }));
    res.json(out);
  });

  r.get('/sessions/:id/image/:slideId', async (req, res) => {
    const rows = await db.query<{ url: string | null }>(
      `SELECT sl->>'imageUrl' AS url FROM sessions, jsonb_array_elements(slides) sl
       WHERE sessions.id = $1 AND sl->>'id' = $2`,
      [req.params.id, req.params.slideId],
    );
    const m = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(rows[0]?.url ?? '');
    if (!m) return res.status(404).json({ error: 'Not found' });
    res.set('Cache-Control', 'private, max-age=86400').type(m[1]).send(Buffer.from(m[2], 'base64'));
  });

  r.delete('/sessions/:id', async (req, res) => {
    await db.query('DELETE FROM sessions WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  });

  r.get('/sessions/:id/results', async (req, res) => {
    const rows = await db.query<{ id: string; title: string; slides: Slide[]; state: { hiddenText?: Record<string, string[]>; buzz?: Record<string, BuzzState> } | null; started_at: Date; ended_at: Date | null }>(
      'SELECT id, title, slides, state, started_at, ended_at FROM sessions WHERE id = $1',
      [req.params.id],
    );
    const s = rows[0];
    if (!s) return res.status(404).json({ error: 'Not found' });
    const people = await db.query<{ id: string; nickname: string; avatar: number; score: number }>(
      'SELECT id, nickname, avatar, score FROM participants WHERE session_id = $1 AND NOT kicked',
      [s.id],
    );
    const byId = new Map(people.map((p) => [p.id, p]));
    const resp = await db.query<{ slide_id: string; participant_id: string; value: AnswerValue; is_correct: boolean | null; answered_ms: number }>(
      'SELECT slide_id, participant_id, value, is_correct, answered_ms FROM responses WHERE session_id = $1',
      [s.id],
    );
    const hidden = (s.state?.hiddenText ?? {}) as Record<string, string[]>;
    const buzzIds = new Set(s.slides.filter((sl) => sl.type === 'buzz').map((sl) => sl.id));
    const questions: SessionResults['questions'] = s.slides.filter((sl) => isInteractive(sl.type)).map((sl) => {
      if (sl.type === 'buzz') {
        // One right answer ends the question, so a share of right answers would say nothing useful.
        const entries = buzzEntries(s.state?.buzz?.[sl.id], (pid) => byId.get(pid), turnOrder);
        return { slideId: sl.id, result: { kind: 'buzz', entries }, responses: entries.length, correctPct: null, avgMs: null };
      }
      const rs = resp.filter((x) => x.slide_id === sl.id);
      const quiz = isScored(sl);
      return {
        slideId: sl.id,
        result: aggregate(sl, rs.map((x) => x.value), hidden[sl.id] ?? [], rs.map((x) => byId.get(x.participant_id)).filter((p): p is NonNullable<typeof p> => !!p).map((p) => ({ id: p.id, nickname: p.nickname, avatar: p.avatar }))),
        responses: rs.length,
        correctPct: quiz && rs.length ? Math.round((100 * rs.filter((x) => x.is_correct).length) / rs.length) : quiz ? 0 : null,
        avgMs: rs.length ? Math.round(rs.reduce((a, x) => a + x.answered_ms, 0) / rs.length) : null,
      };
    });
    const students = rank(people).map((p) => {
      const mine = resp.filter((x) => x.participant_id === p.id);
      return {
        id: p.id,
        nickname: p.nickname,
        score: p.score,
        rank: p.rank,
        correct: mine.filter((x) => x.is_correct && !buzzIds.has(x.slide_id)).length,
        buzzWins: mine.filter((x) => x.is_correct && buzzIds.has(x.slide_id)).length,
        answered: mine.filter((x) => !buzzIds.has(x.slide_id)).length + [...buzzIds].filter((q) => s.state?.buzz?.[q]?.recs.some((x) => x.pid === p.id)).length,
      };
    });
    const qa = await db.query<{ text: string; votes: number; answered: boolean; author: string }>(
      `SELECT q.text, q.answered, p.nickname AS author,
              (SELECT count(*)::int FROM qa_votes v WHERE v.question_id = q.id) AS votes
       FROM qa_questions q JOIN participants p ON p.id = q.participant_id
       WHERE q.session_id = $1 AND NOT q.hidden
       ORDER BY votes DESC, q.created_at`,
      [s.id],
    );
    const out: SessionResults = {
      id: s.id,
      title: s.title,
      startedAt: iso(s.started_at)!,
      endedAt: iso(s.ended_at),
      slides: s.slides,
      questions,
      students,
      qa,
    };
    res.json(out);
  });

  return r;
}
