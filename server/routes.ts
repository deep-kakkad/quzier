// REST API for the teacher dashboard, editor and reports.
import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import type { Db } from './db.ts';
import type { LiveManager } from './live.ts';
import { checkPassword, clearCookie, isAuthed, issueCookie, issueSocketToken, requireAuth } from './auth.ts';
import { rank } from './scoring.ts';
import {
  isInteractive,
  isQuiz,
  type Presentation,
  type PresentationSummary,
  type SessionResults,
  type SessionSummary,
  type Slide,
  type SlideType,
} from '../shared/types.ts';

const TYPES: SlideType[] = ['mcq', 'ynm', 'quiz', 'tf', 'heading'];
const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));

/** Validates and normalises slides coming from the editor. */
function cleanSlides(input: unknown): Slide[] | null {
  if (!Array.isArray(input) || input.length > 200) return null;
  const out: Slide[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const type = r.type as SlideType;
    if (!TYPES.includes(type)) return null;
    const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
    let options = Array.isArray(r.options) ? r.options.map((o) => str(o, 120)) : [];
    if (type === 'ynm') options = ['Yes', 'No', 'Maybe'];
    if (type === 'tf') options = ['True', 'False'];
    if (type === 'heading') options = [];
    if (type === 'mcq' || type === 'quiz') options = options.slice(0, 8);
    const slide: Slide = {
      id: typeof r.id === 'string' && r.id.length <= 64 ? r.id : crypto.randomUUID(),
      type,
      question: str(r.question, 300),
      options,
      timer: [0, 10, 20, 30, 60].includes(Number(r.timer)) ? Number(r.timer) : 0,
    };
    if (type === 'heading') slide.body = str(r.body, 1000);
    if (isQuiz(type)) {
      const c = Number(r.correct);
      slide.correct = Number.isInteger(c) && c >= 0 && c < options.length ? c : 0;
    }
    out.push(slide);
  }
  return out;
}

export function apiRouter(db: Db, live: LiveManager) {
  const r = express.Router();
  r.use(express.json({ limit: '1mb' }));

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
    const sessionId = await live.findByCode(req.params.code);
    if (!sessionId) return res.status(404).json({ error: 'No live session with that code.' });
    res.json({ ok: true });
  });

  // Everything below needs the teacher to be logged in.
  r.use(requireAuth);

  r.get('/socket-token', (_req, res) => res.json({ token: issueSocketToken() }));

  // ----- Presentations -----
  r.get('/presentations', async (_req, res) => {
    const rows = await db.query<{ id: string; title: string; slide_count: number; updated_at: Date; session_count: number }>(
      `SELECT p.id, p.title, jsonb_array_length(p.slides)::int AS slide_count, p.updated_at,
              (SELECT count(*)::int FROM sessions s WHERE s.presentation_id = p.id) AS session_count
       FROM presentations p ORDER BY p.updated_at DESC`,
    );
    const out: PresentationSummary[] = rows.map((x) => ({
      id: x.id,
      title: x.title,
      slideCount: x.slide_count,
      updatedAt: iso(x.updated_at)!,
      sessionCount: x.session_count,
    }));
    res.json(out);
  });

  r.post('/presentations', async (req, res) => {
    const id = crypto.randomUUID();
    const title = (typeof req.body?.title === 'string' && req.body.title.trim().slice(0, 120)) || 'Untitled presentation';
    const slides = cleanSlides(req.body?.slides ?? []) ?? [];
    await db.query('INSERT INTO presentations (id, title, slides) VALUES ($1, $2, $3::jsonb)', [id, title, JSON.stringify(slides)]);
    res.status(201).json({ id });
  });

  r.get('/presentations/:id', async (req, res) => {
    const rows = await db.query<{ id: string; title: string; slides: Slide[]; updated_at: Date }>(
      'SELECT id, title, slides, updated_at FROM presentations WHERE id = $1',
      [req.params.id],
    );
    const p = rows[0];
    if (!p) return res.status(404).json({ error: 'Not found' });
    const out: Presentation = { id: p.id, title: p.title, slides: p.slides, updatedAt: iso(p.updated_at)! };
    res.json(out);
  });

  r.put('/presentations/:id', async (req, res) => {
    const slides = cleanSlides(req.body?.slides);
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) || 'Untitled presentation' : null;
    if (!slides || !title) return res.status(400).json({ error: 'Invalid presentation' });
    const rows = await db.query(
      'UPDATE presentations SET title = $2, slides = $3::jsonb, updated_at = now() WHERE id = $1 RETURNING id',
      [req.params.id, title, JSON.stringify(slides)],
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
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

  r.delete('/sessions/:id', async (req, res) => {
    await db.query('DELETE FROM sessions WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  });

  r.get('/sessions/:id/results', async (req, res) => {
    const rows = await db.query<{ id: string; title: string; slides: Slide[]; started_at: Date; ended_at: Date | null }>(
      'SELECT id, title, slides, started_at, ended_at FROM sessions WHERE id = $1',
      [req.params.id],
    );
    const s = rows[0];
    if (!s) return res.status(404).json({ error: 'Not found' });
    const people = await db.query<{ id: string; nickname: string; score: number }>(
      'SELECT id, nickname, score FROM participants WHERE session_id = $1 AND NOT kicked',
      [s.id],
    );
    const resp = await db.query<{ slide_id: string; participant_id: string; value: number; is_correct: boolean | null; answered_ms: number }>(
      'SELECT slide_id, participant_id, value, is_correct, answered_ms FROM responses WHERE session_id = $1',
      [s.id],
    );
    const questions = s.slides.filter((sl) => isInteractive(sl.type)).map((sl) => {
      const rs = resp.filter((x) => x.slide_id === sl.id);
      const tally = sl.options.map(() => 0);
      for (const x of rs) if (tally[Number(x.value)] !== undefined) tally[Number(x.value)]++;
      const quiz = isQuiz(sl.type);
      return {
        slideId: sl.id,
        tally,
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
        correct: mine.filter((x) => x.is_correct).length,
        answered: mine.length,
      };
    });
    const out: SessionResults = {
      id: s.id,
      title: s.title,
      startedAt: iso(s.started_at)!,
      endedAt: iso(s.ended_at),
      slides: s.slides,
      questions,
      students,
    };
    res.json(out);
  });

  return r;
}
