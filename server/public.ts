// Public quizzes (played alone, no login) and the certificates that come from them and from live classes.
import crypto from 'node:crypto';
import type { NextFunction, Request, Response, Router } from 'express';
import type { Db } from './db.ts';
import { isAuthed } from './auth.ts';
import { isProfane } from './profanity.ts';
import { isCorrect, validateAnswer } from '../shared/answers.ts';
import { correctSet, isScored, type AnswerValue, type Slide } from '../shared/types.ts';
import {
  CODE_CHARS, CODE_LENGTH, MAX_CERT_NAME, answerText, cleanCode, isPlayable, publicQuestion, unshuffle,
  type Certificate, type CertificateLookup, type PlayState, type PublicQuizInfo, type PublicSettings, type Reveal, type SessionCertificates,
} from '../shared/public.ts';

const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
const tidy = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Changes when the options or the right answer change, so old answers to a rewritten question stop counting. */
const questionKey = (s: Slide) => crypto.createHash('sha1').update(JSON.stringify([s.type, s.options, correctSet(s), s.accepted ?? []])).digest('hex').slice(0, 16);

/** The day the person's own clock shows, if it is plausible. */
function dayOf(v: unknown, near: Date): string {
  const s = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
  const off = Math.abs(new Date(`${s}T12:00:00Z`).getTime() - near.getTime());
  return off <= 36 * 3600_000 ? s : near.toISOString().slice(0, 10);
}

/** Generous on purpose: a whole school can share one address. It only stops scripts. */
function limiter(max: number, windowMs = 60_000) {
  const hits = new Map<string, { n: number; until: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
    const ip = req.ip ?? '';
    const h = hits.get(ip);
    if (!h || h.until < now) hits.set(ip, { n: 1, until: now + windowMs });
    else if (++h.n > max) return void res.status(429).json({ error: 'Too many requests. Wait a minute.' });
    next();
  };
}

interface CertRow {
  code: string; kind: 'completed' | 'passed'; name: string; title: string; correct: number; total: number;
  hits: boolean[] | null; try_no: number | null; pass_mark: number | null; teacher: string | null; day: string;
  participant_id: string | null; withdrawn_at: Date | null;
}
const toCert = (c: CertRow): Certificate => ({
  code: c.code, kind: c.kind, name: c.name, title: c.title, correct: c.correct, total: c.total,
  hits: c.hits, tryNo: c.try_no, passMark: c.pass_mark, teacher: c.teacher, day: c.day,
});

interface PlayRow { id: string; presentation_id: string; slide_ids: string[]; total: number; score: number; try_no: number; finished_at: Date | null; title: string; slides: Slide[]; is_public: boolean }

/** Routes anyone can call. Mount before requireAuth. */
export function publicRoutes(r: Router, db: Db) {
  const starts = limiter(300);
  const plays = limiter(3000);
  const lookups = limiter(300);

  const quiz = async (publicId: string) =>
    (await db.query<{ id: string; title: string; slides: Slide[] }>('SELECT id, title, slides FROM presentations WHERE public_id = $1 AND is_public', [publicId.toLowerCase()]))[0];
  const play = async (id: string) =>
    (await db.query<PlayRow>(
      `SELECT x.id, x.presentation_id, x.slide_ids, x.total, x.score, x.try_no, x.finished_at, p.title, p.slides, p.is_public
       FROM public_plays x JOIN presentations p ON p.id = x.presentation_id WHERE x.id = $1`, [id]))[0];
  const answersOf = (id: string) => db.query<{ slide_id: string; is_correct: boolean }>('SELECT slide_id, is_correct FROM public_answers WHERE play_id = $1', [id]);

  /** Questions of this play that are still in the deck and not answered yet. */
  const left = (p: PlayRow, done: Set<string>) => {
    const ok = new Map(p.slides.filter(isPlayable).map((s) => [s.id, s]));
    return p.slide_ids.filter((id) => ok.has(id) && !done.has(id)).map((id) => ok.get(id)!);
  };

  async function state(p: PlayRow): Promise<PlayState> {
    const answered = new Map((await answersOf(p.id)).map((a) => [a.slide_id, a.is_correct]));
    const open = left(p, new Set(answered.keys()));
    if (!p.finished_at && !open.length && answered.size) {
      p.total = answered.size;
      p.score = [...answered.values()].filter(Boolean).length;
      p.finished_at = new Date();
      await db.query('UPDATE public_plays SET total = $2, score = $3, finished_at = now() WHERE id = $1 AND finished_at IS NULL', [p.id, p.total, p.score]);
    }
    let dist: number[] | null = null;
    let certificate: Certificate | null = null;
    if (p.finished_at) {
      const rows = await db.query<{ score: number; n: number }>(
        `SELECT score, count(*)::int AS n FROM public_plays
         WHERE presentation_id = $1 AND counted AND finished_at IS NOT NULL AND total = $2 AND id <> $3 GROUP BY score`,
        [p.presentation_id, p.total, p.id],
      );
      dist = Array.from({ length: p.total + 1 }, (_, i) => rows.find((x) => x.score === i)?.n ?? 0);
      const c = (await db.query<CertRow>('SELECT * FROM certificates WHERE play_id = $1 AND withdrawn_at IS NULL', [p.id]))[0];
      certificate = c ? toCert(c) : null;
    }
    return {
      id: p.id, title: p.title,
      questions: open.map(publicQuestion),
      answers: p.slide_ids.filter((id) => answered.has(id)).map((id) => ({ id, correct: !!answered.get(id) })),
      finished: !!p.finished_at, score: p.score, total: p.finished_at ? p.total : answered.size + open.length, tryNo: p.try_no, dist, certificate,
    };
  }

  r.get('/public/quiz/:pid', lookups, async (req, res) => {
    const q = await quiz(String(req.params.pid));
    const n = q?.slides.filter(isPlayable).length ?? 0;
    if (!q || !n) return void res.status(404).json({ error: 'This quiz isn’t public right now.' });
    const [c] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM public_plays WHERE presentation_id = $1 AND counted AND finished_at IS NOT NULL', [q.id]);
    res.json({ title: q.title, questions: n, players: c.n } satisfies PublicQuizInfo);
  });

  r.post('/public/quiz/:pid/plays', starts, async (req, res) => {
    const q = await quiz(String(req.params.pid));
    const ids = q?.slides.filter(isPlayable).map((s) => s.id) ?? [];
    if (!q || !ids.length) return void res.status(404).json({ error: 'This quiz isn’t public right now.' });
    const player = tidy(req.body?.player, 64);
    if (player.length < 16) return void res.status(400).json({ error: 'Reload the page and try again.' });
    const [before] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM public_plays WHERE presentation_id = $1 AND player = $2', [q.id, player]);
    const id = crypto.randomUUID();
    // Only first tries count towards the crowd, and never the teacher's own test plays.
    await db.query(
      'INSERT INTO public_plays (id, presentation_id, player, try_no, counted, slide_ids, total) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)',
      [id, q.id, player, before.n + 1, before.n === 0 && !isAuthed(req.headers.cookie), JSON.stringify(ids), ids.length],
    );
    res.status(201).json(await state((await play(id))!));
  });

  r.get('/public/plays/:id', plays, async (req, res) => {
    const p = await play(String(req.params.id));
    if (!p || (!p.is_public && !p.finished_at)) return void res.status(404).json({ error: 'This quiz isn’t public right now.' });
    res.set('Cache-Control', 'no-store').json(await state(p));
  });

  r.post('/public/plays/:id/answers', plays, async (req, res) => {
    const p = await play(String(req.params.id));
    if (!p || !p.is_public) return void res.status(404).json({ error: 'This quiz isn’t public right now.' });
    const s = p.slides.find((x) => x.id === req.body?.slideId && p.slide_ids.includes(x.id) && isPlayable(x));
    if (!s) return void res.status(410).json({ error: 'This question was just changed.' });
    const raw = req.body?.value;
    const value: AnswerValue | null = raw === null || raw === undefined ? null : validateAnswer(s, unshuffle(s, raw));
    if (raw != null && value === null) return void res.status(400).json({ error: 'That answer didn’t work. Try again.' });
    const key = questionKey(s);
    // The first answer stands, even if the phone sends it twice.
    await db.query(
      'INSERT INTO public_answers (play_id, slide_id, qkey, value, is_correct) VALUES ($1, $2, $3, $4::jsonb, $5) ON CONFLICT DO NOTHING',
      [p.id, s.id, key, JSON.stringify(value), value !== null && isCorrect(s, value) === true],
    );
    const [mine] = await db.query<{ is_correct: boolean }>('SELECT is_correct FROM public_answers WHERE play_id = $1 AND slide_id = $2', [p.id, s.id]);
    const byOption = publicQuestion(s).kind === 'choice';
    const rows = await db.query<{ value: AnswerValue | null; is_correct: boolean; n: number }>(
      `SELECT ${byOption ? 'a.value' : 'NULL::jsonb AS value'}, a.is_correct, count(*)::int AS n
       FROM public_answers a JOIN public_plays x ON x.id = a.play_id
       WHERE a.slide_id = $1 AND a.qkey = $2 AND x.presentation_id = $3 AND x.counted AND a.play_id <> $4
       GROUP BY ${byOption ? 'a.value, ' : ''}a.is_correct`,
      [s.id, key, p.presentation_id, p.id],
    );
    const sum = (f: (x: (typeof rows)[number]) => boolean) => rows.filter(f).reduce((a, x) => a + x.n, 0);
    const out: Reveal = {
      correct: mine.is_correct,
      right: correctSet(s),
      answer: answerText(s),
      ...(s.explanation ? { explanation: s.explanation } : {}),
      crowd: byOption ? s.options.map((_, i) => sum((x) => x.value === i)) : [sum((x) => x.is_correct), sum((x) => !x.is_correct)],
    };
    res.json(out);
  });

  r.post('/public/plays/:id/certificate', starts, async (req, res) => {
    const p = await play(String(req.params.id));
    if (!p) return void res.status(404).json({ error: 'This quiz isn’t public right now.' });
    const st = await state(p);
    if (!st.finished) return void res.status(409).json({ error: 'Finish the quiz first.' });
    const name = tidy(req.body?.name, MAX_CERT_NAME);
    if (name.length < 2) return void res.status(400).json({ error: 'Type your name first.' });
    if (isProfane(name)) return void res.status(400).json({ error: 'Please use your real name.' });
    const c = await saveCert(db, 'play_id', p.id, { kind: 'completed', name, title: p.title, correct: st.score, total: st.total, hits: st.answers.map((a) => a.correct), tryNo: p.try_no, passMark: null, teacher: null, day: dayOf(req.body?.day, new Date()) });
    if (!c) return void res.status(403).json({ error: 'This certificate was withdrawn.' });
    res.json(c);
  });

  /** The check page. Names are only ever reachable with the full code. */
  r.get('/certificates/:code', lookups, async (req, res) => {
    const c = (await db.query<CertRow>('SELECT * FROM certificates WHERE code = $1', [cleanCode(String(req.params.code))]))[0];
    res.set({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' });
    if (!c) return void res.status(404).json({ error: 'No certificate has this code.' });
    res.json((c.withdrawn_at ? { withdrawn: true } : { withdrawn: false, certificate: toCert(c) }) satisfies CertificateLookup);
  });

  /** A student's phone asks whether its certificate is ready, using the secret it got when it joined. */
  r.post('/my-certificate', plays, async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const rows = token
      ? await db.query<{ code: string }>('SELECT c.code FROM participants p JOIN certificates c ON c.participant_id = p.id WHERE p.token = $1 AND c.withdrawn_at IS NULL ORDER BY c.issued_at DESC LIMIT 1', [token])
      : [];
    res.json({ code: rows[0]?.code ?? null });
  });
}

/** Creates the certificate, or corrects it in place so a link already shared keeps working. */
async function saveCert(db: Db, by: 'play_id' | 'participant_id', id: string, c: Omit<Certificate, 'code'>): Promise<Certificate | null> {
  // A withdrawn public certificate stays withdrawn; a teacher giving one again brings theirs back.
  const again = by === 'play_id' ? 'WHERE certificates.withdrawn_at IS NULL' : '';
  for (let i = 0; ; i++) {
    try {
      const rows = await db.query<CertRow>(
        `INSERT INTO certificates (code, kind, ${by}, name, title, correct, total, hits, try_no, pass_mark, teacher, day)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12)
         ON CONFLICT (${by}) DO UPDATE SET name = excluded.name, title = excluded.title, pass_mark = excluded.pass_mark, teacher = excluded.teacher, withdrawn_at = NULL ${again}
         RETURNING *`,
        [newCode(), c.kind, id, c.name, c.title, c.correct, c.total, c.hits ? JSON.stringify(c.hits) : null, c.tryNo, c.passMark, c.teacher, c.day],
      );
      return rows[0] ? toCert(rows[0]) : null;
    } catch (e) {
      if ((e as { code?: string }).code !== '23505' || i >= 4) throw e; // a code already in use: draw another
    }
  }
}

/** Routes for the signed-in teacher. Mount after requireAuth. */
export function teacherPublicRoutes(r: Router, db: Db) {
  async function settings(id: string): Promise<PublicSettings | null> {
    const p = (await db.query<{ title: string; slides: Slide[]; public_id: string | null; is_public: boolean }>('SELECT title, slides, public_id, is_public FROM presentations WHERE id = $1', [id]))[0];
    if (!p) return null;
    const [s] = await db.query<{ n: number; avg: number | null }>(
      'SELECT count(*)::int AS n, round(avg(100.0 * score / greatest(total, 1)))::int AS avg FROM public_plays WHERE presentation_id = $1 AND counted AND finished_at IS NOT NULL', [id]);
    return { on: p.is_public, publicId: p.public_id, playable: p.slides.filter(isPlayable).length, slides: p.slides.length, untitled: /^untitled/i.test(p.title.trim()), players: s.n, average: s.avg };
  }

  r.get('/presentations/:id/public', async (req, res) => {
    const s = await settings(String(req.params.id));
    if (!s) return void res.status(404).json({ error: 'Not found' });
    res.json(s);
  });

  r.post('/presentations/:id/public', async (req, res) => {
    const id = String(req.params.id);
    const s = await settings(id);
    if (!s) return void res.status(404).json({ error: 'Not found' });
    const on = req.body?.on === true;
    if (on && s.untitled) return void res.status(400).json({ error: 'Give the quiz a title first. Players see it.' });
    if (on && !s.playable) return void res.status(400).json({ error: 'Add at least one finished question with a right answer.' });
    // The link stays the same when a quiz is switched off and on again.
    await db.query('UPDATE presentations SET is_public = $2, public_id = COALESCE(public_id, $3) WHERE id = $1', [id, on, on ? newCode().toLowerCase() : null]);
    res.json(await settings(id));
  });

  r.get('/sessions/:id/certificates', async (req, res) => {
    const rows = await db.query<CertRow>('SELECT * FROM certificates WHERE session_id = $1 ORDER BY name', [req.params.id]);
    const [last] = await db.query<{ teacher: string }>("SELECT teacher FROM certificates WHERE kind = 'passed' AND teacher IS NOT NULL AND withdrawn_at IS NULL ORDER BY issued_at DESC LIMIT 1");
    res.json({ teacher: rows[0]?.teacher ?? last?.teacher ?? '', issued: rows.map((c) => ({ participantId: c.participant_id!, withdrawn: !!c.withdrawn_at, certificate: toCert(c) })) } satisfies SessionCertificates);
  });

  r.post('/sessions/:id/certificates', async (req, res) => {
    const sid = String(req.params.id);
    const s = (await db.query<{ slides: Slide[]; started_at: Date; ended_at: Date | null }>('SELECT slides, started_at, ended_at FROM sessions WHERE id = $1', [sid]))[0];
    if (!s) return void res.status(404).json({ error: 'Not found' });
    if (!s.ended_at) return void res.status(409).json({ error: 'End the lesson first.' });
    const teacher = tidy(req.body?.teacher, 60);
    const title = tidy(req.body?.title, 120);
    if (!teacher || !title) return void res.status(400).json({ error: 'Fill in your name and the class name.' });
    // Buzzers have one winner, so they don't count towards a pass. Nor do questions the class never got to.
    const asked = new Set((await db.query<{ slide_id: string }>('SELECT DISTINCT slide_id FROM responses WHERE session_id = $1', [sid])).map((x) => x.slide_id));
    const graded = s.slides.filter((x) => isScored(x) && x.type !== 'buzz' && asked.has(x.id)).map((x) => x.id);
    const mark = Number(req.body?.passMark);
    if (!Number.isInteger(mark) || mark < 1 || mark > graded.length) return void res.status(400).json({ error: 'Set a pass mark.' });
    const scores = await db.query<{ id: string; slide_id: string | null }>(
      `SELECT p.id, a.slide_id FROM participants p LEFT JOIN responses a ON a.participant_id = p.id AND a.session_id = p.session_id AND a.is_correct
       WHERE p.session_id = $1 AND NOT p.kicked`, [sid]);
    const right = new Map<string, number>();
    for (const x of scores) right.set(x.id, (right.get(x.id) ?? 0) + (x.slide_id && graded.includes(x.slide_id) ? 1 : 0));
    const people: { id: string; name: string }[] = [];
    for (const x of Array.isArray(req.body?.people) ? req.body.people.slice(0, 500) : []) {
      const name = tidy(x?.name, MAX_CERT_NAME);
      if (!right.has(x?.id) || name.length < 2) return void res.status(400).json({ error: 'Every certificate needs a full name.' });
      if (right.get(x.id)! < mark) return void res.status(400).json({ error: `${name} is below the pass mark.` });
      people.push({ id: x.id, name });
    }
    if (!people.length) return void res.status(400).json({ error: 'Pick at least one student.' });
    const day = dayOf(req.body?.day, new Date(s.started_at));
    for (const p of people) {
      await saveCert(db, 'participant_id', p.id, { kind: 'passed', name: p.name, title, correct: right.get(p.id)!, total: graded.length, hits: null, tryNo: null, passMark: mark, teacher, day });
      await db.query('UPDATE certificates SET session_id = $2 WHERE participant_id = $1', [p.id, sid]);
    }
    res.json({ ok: true, given: people.length });
  });

  r.post('/certificates/:code/withdraw', async (req, res) => {
    const rows = await db.query('UPDATE certificates SET withdrawn_at = CASE WHEN $2::boolean THEN now() ELSE NULL END WHERE code = $1 RETURNING code', [cleanCode(String(req.params.code)), req.body?.withdrawn !== false]);
    if (!rows.length) return void res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  });
}
