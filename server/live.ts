// Live sessions: in-memory state for each running class, synced over Socket.IO
// and written through to the database so nothing is lost on a restart.
import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import type { Db } from './db.ts';
import { isAuthed, verifySocketToken } from './auth.ts';
import { isProfane } from './profanity.ts';
import { rank, scorePoints } from './scoring.ts';
import { aggregate, isCorrect, validateAnswer } from '../shared/answers.ts';
import { BUZZ_SETTLE_MS, buzzEntries, buzzOrder, buzzSeconds, buzzUp, buzzWinner, callNext, canBuzz, dropBuzz, mark, newBuzz, press, reactionTime, type BuzzState } from '../shared/buzzer.ts';
import {
  AVATAR_COUNT,
  DEFAULT_THEME,
  JOIN_CODE_HOURS,
  REACTIONS,
  THEME_IDS,
  isInteractive,
  isQuiz,
  isScored,
  type AnswerValue,
  type QaQuestion,
  type HostView,
  type JoinErr,
  type JoinOk,
  type Phase,
  type PlayerBuzz,
  type PlayerView,
  type Slide,
  type ThemeId,
  type EndSummary,
  type JoinStatus,
  type RecapItem,
  type ShareInfo,
  correctSet,
} from '../shared/types.ts';

const themeId = (t: unknown): ThemeId => {
  const id = (t as { id?: unknown } | null)?.id;
  return THEME_IDS.includes(id as ThemeId) ? (id as ThemeId) : DEFAULT_THEME;
};

interface Participant {
  id: string;
  nickname: string;
  avatar: number;
  token: string;
  score: number;
  kicked: boolean;
  sockets: Set<string>;
}

interface Answer {
  value: AnswerValue;
  correct: boolean | null;
  points: number;
  ms: number;
}

interface PersistedState {
  index?: number;
  phase?: Phase;
  timerEndsAt?: number | null;
  scored?: string[];
  visited?: string[];
  hiddenText?: Record<string, string[]>;
  buzz?: Record<string, BuzzState>;
  qaOpen?: boolean;
}

interface Qa {
  id: string;
  pid: string;
  text: string;
  hidden: boolean;
  answered: boolean;
  votes: Set<string>;
  at: number;
}

interface Live {
  id: string;
  code: string;
  title: string;
  theme: ThemeId;
  slides: Slide[];
  phase: Phase;
  index: number;
  slideStartedAt: number;
  timerEndsAt: number | null;
  timer: NodeJS.Timeout | null;
  participants: Map<string, Participant>;
  /** slideId -> participantId -> answer */
  answers: Map<string, Map<string, Answer>>;
  /** Quiz slides whose points have been added to scores (happens on reveal). */
  scored: Set<string>;
  visited: Set<string>;
  /** slideId -> normalised typed answers the teacher hid from the results. */
  hiddenText: Map<string, Set<string>>;
  /** Buzzer slides: slideId -> who buzzed, whose turn it is and how it ended. */
  buzz: Map<string, BuzzState>;
  /** Set while a round of buzzes is being gathered into one update. */
  buzzTimer: NodeJS.Timeout | null;
  /** Participants who pressed "I'm confused" on the current slide. */
  confused: Set<string>;
  qa: Map<string, Qa>;
  qaOpen: boolean;
  lastReaction: Map<string, number>;
  lastQuestion: Map<string, number>;
}

const QA_MAX = 280;
const QA_COOLDOWN_MS = 10_000;
const REACTION_COOLDOWN_MS = 1_500;

const GRACE_MS = 750; // network slack after the timer hits zero
const MAX_PARTICIPANTS = 200;

const id = () => crypto.randomUUID();
const token = () => crypto.randomBytes(18).toString('base64url');

export class LiveManager {
  private sessions = new Map<string, Live>();
  private loading = new Map<string, Promise<Live | null>>();

  constructor(
    private db: Db,
    private io: Server,
  ) {
    io.on('connection', (socket) => this.onConnection(socket));
  }

  // ---------- Session lifecycle ----------

  async createSession(presentationId: string): Promise<{ sessionId: string; code: string } | null> {
    const rows = await this.db.query<{ title: string; slides: Slide[]; theme: unknown }>(
      'SELECT title, slides, theme FROM presentations WHERE id = $1',
      [presentationId],
    );
    const p = rows[0];
    if (!p) return null;
    const { code } = await this.ensureJoinCode(presentationId);
    const sessionId = id();
    await this.db.query(
      `INSERT INTO sessions (id, presentation_id, title, join_code, slides, state, theme)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb)`,
      [sessionId, presentationId, p.title, code, JSON.stringify(p.slides), JSON.stringify({ index: -1, phase: 'lobby' }), JSON.stringify({ id: themeId(p.theme) })],
    );
    return { sessionId, code };
  }

  private async freeCode(): Promise<string> {
    for (let i = 0; i < 50; i++) {
      const code = String(crypto.randomInt(100000, 1000000));
      const taken = await this.db.query('SELECT 1 FROM presentations WHERE join_code = $1 AND join_expires_at > now()', [code]);
      if (taken.length === 0) return code;
    }
    throw new Error('Could not find a free join code');
  }

  /**
   * A deck keeps one join code (so the link and QR stay the same between lessons). The code
   * is valid for JOIN_CODE_HOURS after each use, or longer when the teacher extends it.
   */
  async ensureJoinCode(presentationId: string, extendDays?: number): Promise<ShareInfo> {
    const rows = await this.db.query<{ join_code: string | null; join_expires_at: Date | string | null }>(
      'SELECT join_code, join_expires_at FROM presentations WHERE id = $1',
      [presentationId],
    );
    const row = rows[0];
    if (!row) throw new Error('Presentation not found');
    const now = Date.now();
    const current = row.join_expires_at ? new Date(row.join_expires_at).getTime() : 0;
    let code = row.join_code;
    if (!code || current <= now) code = await this.freeCode();
    const floor = now + JOIN_CODE_HOURS * 3600_000;
    const target = extendDays ? now + extendDays * 86400_000 : Math.max(current, floor);
    const expires = new Date(target);
    await this.db.query('UPDATE presentations SET join_code = $2, join_expires_at = $3 WHERE id = $1', [presentationId, code, expires]);
    return { code, expiresAt: expires.toISOString() };
  }

  /** What a join code points at right now: a live session, a deck that hasn't started, or nothing. */
  async lookupCode(code: string): Promise<{ status: JoinStatus; sessionId: string | null } | null> {
    if (!/^\d{6}$/.test(code)) return null;
    const decks = await this.db.query<{ id: string; title: string }>(
      'SELECT id, title FROM presentations WHERE join_code = $1 AND join_expires_at > now()',
      [code],
    );
    const deck = decks[0];
    if (!deck) return null;
    const live = await this.db.query<{ id: string }>(
      'SELECT id FROM sessions WHERE presentation_id = $1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1',
      [deck.id],
    );
    if (live[0]) return { status: { live: true }, sessionId: live[0].id };
    return { status: { live: false, waiting: true, title: deck.title }, sessionId: null };
  }

  async findByCode(code: string): Promise<string | null> {
    return (await this.lookupCode(code))?.sessionId ?? null;
  }

  private async get(sessionId: string): Promise<Live | null> {
    const existing = this.sessions.get(sessionId);
    if (existing) return existing;
    let pending = this.loading.get(sessionId);
    if (!pending) {
      pending = this.load(sessionId).finally(() => this.loading.delete(sessionId));
      this.loading.set(sessionId, pending);
    }
    return pending;
  }

  /** Restores a session from the database (first use, or after a server restart). */
  private async load(sessionId: string): Promise<Live | null> {
    const rows = await this.db.query<{
      id: string;
      title: string;
      join_code: string;
      slides: Slide[];
      state: PersistedState;
      ended_at: string | null;
      theme: unknown;
    }>('SELECT id, title, join_code, slides, state, ended_at, theme FROM sessions WHERE id = $1', [sessionId]);
    const row = rows[0];
    if (!row) return null;
    const st = row.state ?? {};
    const s: Live = {
      id: row.id,
      code: row.join_code,
      title: row.title,
      theme: themeId(row.theme),
      slides: row.slides,
      phase: row.ended_at ? 'ended' : (st.phase ?? 'lobby'),
      index: st.index ?? -1,
      slideStartedAt: Date.now(),
      timerEndsAt: st.timerEndsAt ?? null,
      timer: null,
      participants: new Map(),
      answers: new Map(),
      scored: new Set(st.scored ?? []),
      visited: new Set(st.visited ?? []),
      hiddenText: new Map(Object.entries(st.hiddenText ?? {}).map(([k, v]) => [k, new Set(v)])),
      buzz: new Map(Object.entries(st.buzz ?? {})),
      buzzTimer: null,
      confused: new Set(),
      qa: new Map(),
      qaOpen: !!st.qaOpen,
      lastReaction: new Map(),
      lastQuestion: new Map(),
    };
    const people = await this.db.query<{ id: string; nickname: string; avatar: number; token: string; score: number; kicked: boolean }>(
      'SELECT id, nickname, avatar, token, score, kicked FROM participants WHERE session_id = $1',
      [sessionId],
    );
    for (const p of people) s.participants.set(p.id, { ...p, sockets: new Set() });
    const resp = await this.db.query<{
      slide_id: string;
      participant_id: string;
      value: AnswerValue;
      is_correct: boolean | null;
      points: number;
      answered_ms: number;
    }>('SELECT slide_id, participant_id, value, is_correct, points, answered_ms FROM responses WHERE session_id = $1', [
      sessionId,
    ]);
    for (const r of resp) {
      this.answersFor(s, r.slide_id).set(r.participant_id, {
        value: r.value,
        correct: r.is_correct,
        points: r.points,
        ms: r.answered_ms,
      });
    }
    const qs = await this.db.query<{ id: string; participant_id: string; text: string; hidden: boolean; answered: boolean; created_at: Date }>(
      'SELECT id, participant_id, text, hidden, answered, created_at FROM qa_questions WHERE session_id = $1',
      [sessionId],
    );
    for (const q of qs)
      s.qa.set(q.id, { id: q.id, pid: q.participant_id, text: q.text, hidden: q.hidden, answered: q.answered, votes: new Set(), at: new Date(q.created_at).getTime() });
    if (qs.length) {
      const votes = await this.db.query<{ question_id: string; participant_id: string }>(
        'SELECT v.question_id, v.participant_id FROM qa_votes v JOIN qa_questions q ON q.id = v.question_id WHERE q.session_id = $1',
        [sessionId],
      );
      for (const v of votes) s.qa.get(v.question_id)?.votes.add(v.participant_id);
    }
    // A timer that ran out while the server was down closes the slide.
    if (s.phase === 'open' && s.timerEndsAt) {
      const left = s.timerEndsAt - Date.now();
      if (left <= 0) s.phase = 'closed';
      else s.timer = setTimeout(() => this.timeUp(s), left);
    }
    const slide = s.slides[s.index];
    const b = slide?.type === 'buzz' && s.phase === 'open' ? s.buzz.get(slide.id) : undefined;
    if (b) {
      // Whoever was answering when the server went down gets a fresh countdown.
      if (buzzUp(b)) b.upEndsAt = Date.now() + buzzSeconds(slide) * 1000;
      this.armBuzz(s, slide, b);
    }
    this.sessions.set(sessionId, s);
    return s;
  }

  private answersFor(s: Live, slideId: string) {
    let m = s.answers.get(slideId);
    if (!m) {
      m = new Map();
      s.answers.set(slideId, m);
    }
    return m;
  }

  private persistState(s: Live) {
    const state: PersistedState = {
      index: s.index,
      phase: s.phase,
      timerEndsAt: s.timerEndsAt,
      scored: [...s.scored],
      visited: [...s.visited],
      hiddenText: Object.fromEntries([...s.hiddenText].map(([k, v]) => [k, [...v]])),
      buzz: Object.fromEntries(s.buzz),
      qaOpen: s.qaOpen,
    };
    this.db
      .query('UPDATE sessions SET state = $2::jsonb WHERE id = $1', [s.id, JSON.stringify(state)])
      .catch((e) => console.error('[live] persist state failed', e));
  }

  // ---------- Host actions ----------

  private clearTimer(s: Live) {
    if (s.timer) clearTimeout(s.timer);
    s.timer = null;
  }

  private goTo(s: Live, index: number) {
    this.leaveBuzz(s);
    this.clearTimer(s);
    s.index = index;
    const slide = s.slides[index];
    s.slideStartedAt = Date.now();
    s.timerEndsAt = null;
    s.confused.clear();
    if (!isInteractive(slide.type)) {
      s.phase = 'open';
    } else if (s.visited.has(slide.id)) {
      // Going back to a slide that already ran: show its results, don't reopen voting.
      this.reveal(s);
    } else {
      s.phase = 'open';
      if (slide.type === 'buzz') s.buzz.set(slide.id, newBuzz(s.slideStartedAt, this.sittingOut(s, index)));
      else if (slide.timer > 0) {
        s.timerEndsAt = s.slideStartedAt + slide.timer * 1000;
        s.timer = setTimeout(() => this.timeUp(s), slide.timer * 1000 + GRACE_MS);
      }
    }
    s.visited.add(slide.id);
  }

  private timeUp(s: Live) {
    s.timer = null;
    if (s.phase === 'open') {
      s.phase = 'closed';
      this.persistState(s);
      this.broadcast(s);
    }
  }

  private reveal(s: Live) {
    const slide = s.slides[s.index];
    if (!slide || !isInteractive(slide.type)) return;
    this.clearTimer(s);
    if (slide.type === 'buzz') this.leaveBuzz(s);
    s.phase = 'revealed';
    if (this.score(s, slide)) this.saveScores(s);
  }

  /** Adds a quiz slide's points to scores once. Returns true if anything changed. */
  private score(s: Live, slide: Slide): boolean {
    if (!isScored(slide) || s.scored.has(slide.id)) return false;
    s.scored.add(slide.id);
    if (slide.type === 'buzz') return false; // points were added as each student was marked
    for (const [pid, a] of this.answersFor(s, slide.id)) {
      const p = s.participants.get(pid);
      if (p && a.points) p.score += a.points;
    }
    return true;
  }

  private saveScores(s: Live) {
    for (const p of s.participants.values()) {
      this.db
        .query('UPDATE participants SET score = $2 WHERE id = $1', [p.id, p.score])
        .catch((e) => console.error('[live] score save failed', e));
    }
  }

  private hasQuiz(s: Live) {
    return s.slides.some((sl) => isScored(sl));
  }

  private async end(s: Live) {
    this.leaveBuzz(s);
    this.clearTimer(s);
    s.phase = 'ended';
    await this.db.query('UPDATE sessions SET ended_at = now() WHERE id = $1 AND ended_at IS NULL', [s.id]);
  }

  private async hostAction(s: Live, action: string, payload: { participantId?: string; key?: string; questionId?: string }) {
    const last = s.slides.length - 1;
    switch (action) {
      case 'next':
        if (s.phase === 'ended') return;
        if (s.phase === 'podium') await this.end(s);
        else if (s.index >= last) {
          if (this.hasQuiz(s) && s.participants.size > 0) {
            this.leaveBuzz(s);
            this.clearTimer(s);
            // Count quiz slides the teacher skipped past without revealing.
            if (s.slides.map((sl) => this.score(s, sl)).some(Boolean)) this.saveScores(s);
            s.phase = 'podium';
          } else await this.end(s);
        } else this.goTo(s, s.index + 1);
        break;
      case 'prev':
        if (s.phase === 'podium') {
          s.phase = 'revealed';
        } else if (s.index > 0 && s.phase !== 'ended') this.goTo(s, s.index - 1);
        else if (s.index === 0 && s.phase !== 'ended') {
          this.leaveBuzz(s);
          this.clearTimer(s);
          s.index = -1;
          s.phase = 'lobby';
          s.timerEndsAt = null;
        }
        break;
      case 'close':
        if (s.phase === 'open' && s.index >= 0 && isInteractive(s.slides[s.index].type) && s.slides[s.index].type !== 'buzz') {
          this.clearTimer(s);
          s.phase = 'closed';
        }
        break;
      case 'reveal':
        if (s.phase === 'open' || s.phase === 'closed') this.reveal(s);
        break;
      case 'buzzRight':
      case 'buzzWrong':
      case 'buzzSkip':
        // The id says who the teacher was looking at, so a double tap never marks the next student.
        this.markBuzz(s, action === 'buzzRight' ? 'right' : action === 'buzzWrong' ? 'wrong' : 'skipped', payload.participantId);
        return;
      case 'correct':
        if ((s.phase === 'revealed' || s.phase === 'leaderboard') && isScored(s.slides[s.index] ?? { type: 'heading' }) && s.slides[s.index].type !== 'buzz') s.phase = 'correct';
        break;
      case 'leaderboard':
        if ((s.phase === 'revealed' || s.phase === 'correct') && isScored(s.slides[s.index] ?? { type: 'heading' })) s.phase = 'leaderboard';
        break;
      case 'results':
        if (s.phase === 'leaderboard' || s.phase === 'correct') s.phase = 'revealed';
        break;
      case 'end':
        await this.end(s);
        break;
      case 'resetName': {
        // Replace an unsuitable nickname with a neutral one; the student keeps their place and score.
        const p = payload.participantId ? s.participants.get(payload.participantId) : undefined;
        if (!p) return;
        const taken = new Set([...s.participants.values()].map((x) => x.nickname.toLowerCase()));
        let n = 1;
        while (taken.has(`student ${n}`)) n++;
        p.nickname = `Student ${n}`;
        await this.db.query('UPDATE participants SET nickname = $2 WHERE id = $1', [p.id, p.nickname]);
        break;
      }
      case 'kick': {
        const p = payload.participantId ? s.participants.get(payload.participantId) : undefined;
        if (!p) return;
        p.kicked = true;
        await this.db.query('UPDATE participants SET kicked = true WHERE id = $1', [p.id]);
        for (const sid of p.sockets) {
          const sock = this.io.sockets.sockets.get(sid);
          sock?.emit('player:kicked');
          sock?.disconnect(true);
        }
        p.sockets.clear();
        const slide = s.slides[s.index];
        const b = slide?.type === 'buzz' && s.phase === 'open' ? s.buzz.get(slide.id) : undefined;
        if (b && dropBuzz(b, p.id, slide, Date.now())) this.armBuzz(s, slide, b);
        break;
      }
      case 'hideText':
      case 'showText': {
        const slide = s.slides[s.index];
        if (!slide || slide.type !== 'type' || typeof payload.key !== 'string') return;
        const set = s.hiddenText.get(slide.id) ?? new Set<string>();
        if (action === 'hideText') set.add(payload.key);
        else set.delete(payload.key);
        s.hiddenText.set(slide.id, set);
        break;
      }
      case 'qaToggle':
        s.qaOpen = !s.qaOpen;
        break;
      case 'qaAnswered':
      case 'qaHide': {
        const q = payload.questionId ? s.qa.get(payload.questionId) : undefined;
        if (!q) return;
        if (action === 'qaAnswered') q.answered = !q.answered;
        else q.hidden = true;
        this.db
          .query('UPDATE qa_questions SET answered = $2, hidden = $3 WHERE id = $1', [q.id, q.answered, q.hidden])
          .catch((e) => console.error('[live] qa update failed', e));
        break;
      }
      default:
        return;
    }
    this.persistState(s);
    this.broadcast(s);
  }

  // ---------- Buzzer ----------

  /** The winner of the last buzzer question, if that question said they sit the next one out. */
  private sittingOut(s: Live, index: number): string | undefined {
    for (let i = index - 1; i >= 0; i--) {
      const prev = s.slides[i];
      if (prev.type !== 'buzz' || !s.visited.has(prev.id)) continue;
      const winner = prev.winnerSitsOut ? buzzWinner(s.buzz.get(prev.id)) : undefined;
      // Pointless, and a dead end, when there is nobody else to buzz.
      const others = [...s.participants.values()].some((p) => !p.kicked && p.id !== winner);
      return winner && others ? winner : undefined;
    }
    return undefined;
  }

  /** Closes the current buzzer question when the teacher moves on or shows the answer. */
  private leaveBuzz(s: Live) {
    const slide = s.slides[s.index];
    const b = slide?.type === 'buzz' ? s.buzz.get(slide.id) : undefined;
    if (!b || b.over) return;
    const up = buzzUp(b);
    if (up) up.status = 'line'; // buzzed, never marked
    b.upEndsAt = null;
    b.over = 'answer';
  }

  /** Starts whichever clock the buzzer needs: naming the first student, or the limit on a typed answer. */
  private armBuzz(s: Live, slide: Slide, b: BuzzState) {
    this.clearTimer(s);
    if (b.over) return;
    if (!buzzUp(b)) {
      if (!b.recs.some((r) => r.status === 'line')) return;
      s.timer = setTimeout(() => {
        s.timer = null;
        if (!callNext(b, slide, Date.now())) return;
        this.armBuzz(s, slide, b);
        this.persistState(s);
        this.broadcast(s);
      }, BUZZ_SETTLE_MS);
    } else if (slide.answerBy === 'phone' && b.upEndsAt) {
      s.timer = setTimeout(() => this.markBuzz(s, 'wrong'), Math.max(0, b.upEndsAt - Date.now()) + GRACE_MS);
    }
  }

  private buzz(s: Live, p: Participant, msg: { index?: unknown; round?: unknown; ms?: unknown }): string | null {
    const slide = s.slides[s.index];
    const b = slide?.type === 'buzz' ? s.buzz.get(slide.id) : undefined;
    if (!b || s.phase !== 'open' || b.over) return 'This question is over.';
    if (msg.index !== s.index || msg.round !== b.round) return 'The buzzers were reset. Try again.';
    if (b.sitOut === p.id) return 'You sit this one out.';
    const waiting = !!buzzUp(b) || b.recs.some((r) => r.status === 'line');
    if (!press(b, p.id, reactionTime(msg.ms, Date.now() - b.litAt))) return 'You already buzzed.';
    if (!waiting) this.armBuzz(s, slide, b);
    this.persistState(s);
    for (const sid of p.sockets) this.io.to(sid).emit('player:view', this.playerView(s, p));
    this.buzzSoon(s);
    return null;
  }

  /** A whole class can buzz within a second, so their updates go out together. */
  private buzzSoon(s: Live) {
    if (s.buzzTimer) return;
    s.buzzTimer = setTimeout(() => {
      s.buzzTimer = null;
      const slide = s.slides[s.index];
      const b = slide?.type === 'buzz' ? s.buzz.get(slide.id) : undefined;
      if (!b) return;
      this.broadcastHost(s);
      // Only places in line change here; a change of turn is sent to everyone when it happens.
      for (const r of b.recs) {
        const p = r.status === 'line' ? s.participants.get(r.pid) : undefined;
        if (!p?.sockets.size) continue;
        const view = this.playerView(s, p);
        for (const sid of p.sockets) this.io.to(sid).emit('player:view', view);
      }
    }, 120);
  }

  private markBuzz(s: Live, verdict: 'right' | 'wrong' | 'skipped', pid?: string, said?: string) {
    const slide = s.slides[s.index];
    const b = slide?.type === 'buzz' && s.phase === 'open' ? s.buzz.get(slide.id) : undefined;
    if (!b || (pid && buzzUp(b)?.pid !== pid)) return;
    const now = Date.now();
    const r = mark(b, slide, verdict, now, said);
    if (!r) return;
    const p = s.participants.get(r.pid);
    if (p && verdict !== 'skipped') {
      this.answersFor(s, slide.id).set(p.id, { value: said ?? '', correct: verdict === 'right', points: r.points, ms: r.ms });
      p.score += r.points;
      this.db
        .query(
          `INSERT INTO responses (id, session_id, slide_id, participant_id, value, is_correct, points, answered_ms)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8) ON CONFLICT DO NOTHING`,
          [id(), s.id, slide.id, p.id, JSON.stringify(said ?? ''), verdict === 'right', r.points, r.ms],
        )
        .catch((e) => console.error('[live] save buzz failed', e));
      if (r.points)
        this.db.query('UPDATE participants SET score = $2 WHERE id = $1', [p.id, p.score]).catch((e) => console.error('[live] score save failed', e));
    }
    if (b.over) this.reveal(s);
    else this.armBuzz(s, slide, b);
    this.persistState(s);
    this.broadcast(s);
  }

  private playerBuzz(s: Live, slide: Slide, p: Participant): PlayerBuzz | null {
    const b = s.buzz.get(slide.id);
    if (!b) return null;
    const mine = b.recs.find((r) => r.pid === p.id);
    const up = buzzUp(b);
    const winner = buzzWinner(b);
    const line = buzzOrder(b).filter((r) => r.status === 'up' || r.status === 'line');
    const name = (pid?: string) => (pid ? (s.participants.get(pid)?.nickname ?? null) : null);
    return {
      me: mine?.status ?? (b.sitOut === p.id ? 'sitout' : 'ready'),
      round: b.round,
      pos: mine && up && mine.status === 'line' ? line.indexOf(mine) + 1 : null,
      ms: mine?.ms ?? null,
      behind: mine && up && mine !== up ? Math.max(0, mine.ms - up.ms) : null,
      points: mine?.points ?? 0,
      up: name(up?.pid),
      upEndsAt: b.upEndsAt,
      winner: name(winner),
      over: b.over,
      typed: slide.answerBy === 'phone',
    };
  }

  // ---------- Players ----------

  private async join(
    s: Live,
    socket: Socket,
    nicknameRaw: unknown,
    tokenRaw: unknown,
  ): Promise<JoinOk | JoinErr> {
    if (s.phase === 'ended') return { ok: false, error: 'This session has ended.' };
    // Rejoin with a saved token (refresh, lost Wi-Fi).
    if (typeof tokenRaw === 'string' && tokenRaw) {
      const p = [...s.participants.values()].find((x) => x.token === tokenRaw);
      if (p) {
        if (p.kicked) return { ok: false, error: 'You were removed from this session.' };
        this.attachPlayer(s, socket, p);
        return { ok: true, participantId: p.id, token: p.token, nickname: p.nickname, avatar: p.avatar };
      }
    }
    const nickname = typeof nicknameRaw === 'string' ? nicknameRaw.replace(/\s+/g, ' ').trim() : '';
    if (nickname.length < 2 || nickname.length > 20) return { ok: false, error: 'Nickname must be 2–20 characters.' };
    if (isProfane(nickname)) return { ok: false, error: 'Please choose a different nickname.' };
    const lower = nickname.toLowerCase();
    if ([...s.participants.values()].some((x) => x.nickname.toLowerCase() === lower))
      return { ok: false, error: 'That nickname is taken. Try another.' };
    if (s.participants.size >= MAX_PARTICIPANTS) return { ok: false, error: 'This session is full.' };
    const p: Participant = { id: id(), nickname, avatar: crypto.randomInt(0, AVATAR_COUNT), token: token(), score: 0, kicked: false, sockets: new Set() };
    s.participants.set(p.id, p);
    await this.db.query('INSERT INTO participants (id, session_id, nickname, avatar, token) VALUES ($1, $2, $3, $4, $5)', [
      p.id,
      s.id,
      p.nickname,
      p.avatar,
      p.token,
    ]);
    this.attachPlayer(s, socket, p);
    return { ok: true, participantId: p.id, token: p.token, nickname: p.nickname, avatar: p.avatar };
  }

  private attachPlayer(s: Live, socket: Socket, p: Participant) {
    socket.data.sessionId = s.id;
    socket.data.participantId = p.id;
    p.sockets.add(socket.id);
    // In the lobby every phone shows who's here, so a new arrival is sent to everyone.
    if (s.phase === 'lobby') this.broadcast(s);
    else {
      this.broadcastHost(s);
      socket.emit('player:view', this.playerView(s, p));
    }
  }

  private answer(s: Live, p: Participant, indexRaw: unknown, valueRaw: unknown): string | null {
    const slide = s.slides[s.index];
    if (s.phase !== 'open' || !slide || !isInteractive(slide.type)) return 'Voting is closed.';
    if (indexRaw !== s.index) return 'This question has moved on.';
    if (slide.type === 'buzz') {
      const b = s.buzz.get(slide.id);
      if (slide.answerBy !== 'phone' || !b || buzzUp(b)?.pid !== p.id) return 'It’s not your turn.';
      const said = validateAnswer(slide, valueRaw);
      if (typeof said !== 'string') return 'Type an answer first.';
      if (isProfane(said)) return 'Please rephrase your answer.';
      this.markBuzz(s, isCorrect(slide, said) ? 'right' : 'wrong', p.id, said);
      return null;
    }
    if (s.timerEndsAt && Date.now() > s.timerEndsAt + GRACE_MS) return 'Time is up.';
    const value = validateAnswer(slide, valueRaw);
    if (value === null) return 'Invalid answer.';
    if (typeof value === 'string' && slide.type !== 'draw' && isProfane(value)) return 'Please rephrase your answer.';
    const map = this.answersFor(s, slide.id);
    if (map.has(p.id)) return 'You already answered.';
    const ms = Date.now() - s.slideStartedAt;
    const correct = isCorrect(slide, value);
    const a: Answer = { value, correct, ms, points: scorePoints(correct, ms, slide.timer, slide.speedBonus !== false, slide.points) };
    map.set(p.id, a);
    this.db
      .query(
        `INSERT INTO responses (id, session_id, slide_id, participant_id, value, is_correct, points, answered_ms)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8) ON CONFLICT DO NOTHING`,
        [id(), s.id, slide.id, p.id, JSON.stringify(value), correct, a.points, ms],
      )
      .catch((e) => console.error('[live] save answer failed', e));

    // Everyone who is connected has answered: close voting early (results stay hidden).
    const connected = [...s.participants.values()].filter((x) => !x.kicked && x.sockets.size > 0);
    if (connected.length > 0 && connected.every((x) => map.has(x.id))) {
      this.clearTimer(s);
      s.phase = 'closed';
      this.persistState(s);
      this.broadcast(s);
    } else {
      this.broadcastHost(s);
      for (const sid of p.sockets) this.io.to(sid).emit('player:view', this.playerView(s, p));
    }
    return null;
  }

  // ---------- Views ----------

  private ranked(s: Live) {
    return rank([...s.participants.values()].filter((p) => !p.kicked).map(({ id, nickname, avatar, score }) => ({ id, nickname, avatar, score })));
  }

  hostView(s: Live): HostView {
    const slide = s.index >= 0 && s.phase !== 'podium' && s.phase !== 'ended' ? s.slides[s.index] : null;
    const answers = slide ? this.answersFor(s, slide.id) : new Map<string, Answer>();
    const buzz = slide?.type === 'buzz' ? s.buzz.get(slide.id) : undefined;
    const showResult = slide && isInteractive(slide.type) && slide.type !== 'buzz' && this.isRevealed(s);
    const result = showResult
      ? aggregate(
          slide,
          [...answers.values()].map((a) => a.value),
          s.hiddenText.get(slide.id) ?? [],
          [...answers.keys()].map((pid) => s.participants.get(pid)).filter((p): p is Participant => !!p && !p.kicked).map((p) => ({ id: p.id, nickname: p.nickname, avatar: p.avatar })),
        )
      : null;
    const ranked = this.ranked(s);
    return {
      sessionId: s.id,
      code: s.code,
      title: s.title,
      theme: s.theme,
      phase: s.phase,
      index: s.index,
      total: s.slides.length,
      // Uploaded images are served once from an image URL rather than resent in every update.
      slide: slide?.imageUrl?.startsWith('data:') ? { ...slide, imageUrl: `/api/sessions/${s.id}/image/${slide.id}` } : slide,
      serverNow: Date.now(),
      timerEndsAt: s.phase === 'open' ? s.timerEndsAt : null,
      participants: [...s.participants.values()]
        .filter((p) => !p.kicked)
        .map((p) => ({ id: p.id, nickname: p.nickname, avatar: p.avatar, connected: p.sockets.size > 0, score: p.score })),
      answered: buzz ? buzz.recs.length : answers.size,
      result,
      buzz: buzz
        ? {
            entries: buzzEntries(buzz, (pid) => {
              const p = s.participants.get(pid);
              return p && !p.kicked ? { nickname: p.nickname, avatar: p.avatar, connected: p.sockets.size > 0 } : undefined;
            }),
            upEndsAt: buzz.upEndsAt,
            over: buzz.over,
            round: buzz.round,
            canBuzz: [...s.participants.values()].filter((p) => !p.kicked && p.sockets.size > 0 && canBuzz(buzz, p.id)).length,
          }
        : null,
      leaderboard:
        s.phase === 'leaderboard' ? this.roundRanking(s).slice(0, 10) : s.phase === 'podium' || s.phase === 'ended' ? ranked.slice(0, 5) : null,
      round: slide && isScored(slide) && this.isRevealed(s) ? this.roundSummary(s, slide) : null,
      hasQuiz: this.hasQuiz(s),
      confused: [...s.confused].filter((pid) => s.participants.get(pid)?.kicked === false).length,
      qa: this.qaList(s).map((q) => ({
        id: q.id,
        text: q.text,
        votes: q.votes.size,
        answered: q.answered,
        hidden: q.hidden,
        author: s.participants.get(q.pid)?.nickname ?? '',
      })),
      qaOpen: s.qaOpen,
      summary: s.phase === 'ended' ? this.endSummary(s) : null,
    };
  }

  /** Participation, accuracy and the questions that stood out; shown when the session ends. */
  private endSummary(s: Live): EndSummary {
    const people = [...s.participants.values()].filter((p) => !p.kicked);
    const joined = people.length;
    // Buzzer questions end at the first right answer, so shares of the class don't apply to them.
    const interactive = s.slides.filter((sl) => isInteractive(sl.type) && sl.type !== 'buzz' && s.visited.has(sl.id));
    const rates = interactive.map((sl) => (joined ? Math.min(1, this.answersFor(s, sl.id).size / joined) : 0));
    const quiz = interactive
      .filter((sl) => isScored(sl))
      .map((sl) => {
        const a = [...this.answersFor(s, sl.id).values()];
        return { question: sl.question, n: a.length, correctPct: a.length ? Math.round((100 * a.filter((x) => x.correct).length) / a.length) : null };
      })
      .filter((q): q is { question: string; n: number; correctPct: number } => q.correctPct !== null);
    const sorted = [...quiz].sort((a, b) => a.correctPct - b.correctPct);
    const qa = [...s.qa.values()].filter((q) => !q.hidden).sort((a, b) => b.votes.size - a.votes.size);
    const top = qa[0];
    return {
      joined,
      participation: rates.length && joined ? Math.round((100 * rates.reduce((a, b) => a + b, 0)) / rates.length) : null,
      accuracy: quiz.length ? Math.round(quiz.reduce((a, q) => a + q.correctPct, 0) / quiz.length) : null,
      hardest: sorted.length ? { question: sorted[0].question, correctPct: sorted[0].correctPct } : null,
      easiest: sorted.length > 1 ? { question: sorted[sorted.length - 1].question, correctPct: sorted[sorted.length - 1].correctPct } : null,
      topQuestion: top ? { text: top.text, votes: top.votes.size, author: s.participants.get(top.pid)?.nickname ?? '' } : null,
      questionsAsked: qa.length,
    };
  }

  private isRevealed(s: Live) {
    return s.phase === 'revealed' || s.phase === 'correct' || s.phase === 'leaderboard';
  }

  /** Points each participant earned on the current slide (only once it has been scored). */
  private gainedNow(s: Live): Map<string, number> {
    const slide = s.slides[s.index];
    const out = new Map<string, number>();
    if (!slide || !isScored(slide) || !s.scored.has(slide.id)) return out;
    for (const [pid, a] of this.answersFor(s, slide.id)) if (a.points) out.set(pid, a.points);
    return out;
  }

  /** Current ranking plus this question's points and each person's position before it. */
  private roundRanking(s: Live) {
    const gained = this.gainedNow(s);
    const people = [...s.participants.values()].filter((p) => !p.kicked);
    const before = new Map(rank(people.map((p) => ({ id: p.id, nickname: p.nickname, score: p.score - (gained.get(p.id) ?? 0) }))).map((r) => [r.id, r.rank]));
    return rank(people.map(({ id, nickname, avatar, score }) => ({ id, nickname, avatar, score }))).map((r) => ({
      ...r,
      gained: gained.get(r.id) ?? 0,
      prevRank: before.get(r.id) ?? r.rank,
      streak: this.streakFor(s, r.id),
    }));
  }

  /** How many scored questions in a row, ending at the current one, this student answered correctly. */
  private streakFor(s: Live, pid: string): number {
    let n = 0;
    for (let i = s.index; i >= 0; i--) {
      const slide = s.slides[i];
      if (!slide || !isScored(slide)) continue;
      if (!s.scored.has(slide.id)) continue;
      if (slide.type === 'buzz' && !this.answersFor(s, slide.id).has(pid)) continue; // never got a turn: neither helps nor hurts
      if (this.answersFor(s, slide.id).get(pid)?.correct) n++;
      else break;
    }
    return n;
  }

  private roundSummary(s: Live, slide: Slide) {
    const answers = this.answersFor(s, slide.id);
    const correct = [...answers.entries()]
      .filter(([pid, a]) => a.correct && s.participants.get(pid)?.kicked === false)
      .map(([pid, a]) => ({ id: pid, nickname: s.participants.get(pid)!.nickname, avatar: s.participants.get(pid)!.avatar, ms: a.ms, points: a.points }))
      .sort((a, b) => a.ms - b.ms);
    const active = [...s.participants.values()].filter((p) => !p.kicked);
    const answered = active.filter((p) => answers.has(p.id)).length;
    return { correct, wrong: answered - correct.length, missed: active.length - answered, speedBonus: slide.speedBonus !== false };
  }

  /** True when this student's correct answer was the quickest in the room. */
  private isFastest(s: Live, slide: Slide, p: Participant): boolean {
    const answers = this.answersFor(s, slide.id);
    const mine = answers.get(p.id);
    if (!mine?.correct) return false;
    const best = Math.min(...[...answers.entries()].filter(([pid, a]) => a.correct && !s.participants.get(pid)?.kicked).map(([, a]) => a.ms));
    return mine.ms === best;
  }

  /** The quiz questions this student saw, with their answer, the right answer and whether they were fastest. */
  private recapFor(s: Live, p: Participant): RecapItem[] {
    const out: RecapItem[] = [];
    for (const slide of s.slides) {
      if (!isScored(slide) || !s.visited.has(slide.id)) continue;
      const answers = this.answersFor(s, slide.id);
      const mine = answers.get(p.id);
      if (slide.type === 'buzz' && !mine) continue; // only students who had a turn
      const correctAnswer = slide.type === 'type' || slide.type === 'buzz' ? (slide.accepted ?? []).filter(Boolean).join(' / ') : slide.type === 'rank' ? slide.options.join(' → ') : correctSet(slide).map((i) => slide.options[i] ?? '').join(' + ');
      let myAnswer: string | null = null;
      if (mine && mine.value !== '') myAnswer = typeof mine.value === 'number' ? (slide.options[mine.value] ?? '') : Array.isArray(mine.value) ? mine.value.map((i) => slide.options[i] ?? '').join(slide.type === 'rank' ? ' → ' : ' + ') : String(mine.value);
      let fastest = false;
      if (mine?.correct && slide.type !== 'buzz') {
        const fastestMs = Math.min(...[...answers.entries()].filter(([pid, a]) => a.correct && !s.participants.get(pid)?.kicked).map(([, a]) => a.ms));
        fastest = mine.ms === fastestMs;
      }
      out.push({ question: slide.question, correct: mine ? !!mine.correct : null, myAnswer, correctAnswer, explanation: slide.explanation, points: mine?.points ?? 0, ms: slide.type === 'buzz' ? null : (mine?.ms ?? null), fastest, ...(slide.type === 'buzz' && { buzzed: true }) });
    }
    return out;
  }

  /** Q&A sorted for display: unanswered first, then most votes, then oldest. */
  private qaList(s: Live) {
    return [...s.qa.values()].sort(
      (a, b) => Number(a.answered) - Number(b.answered) || b.votes.size - a.votes.size || a.at - b.at,
    );
  }

  playerView(s: Live, p: Participant): PlayerView {
    const slide = s.index >= 0 && s.phase !== 'podium' && s.phase !== 'ended' ? s.slides[s.index] : null;
    const mine = slide ? this.answersFor(s, slide.id).get(p.id) : undefined;
    const revealed = this.isRevealed(s);
    const ranked = this.ranked(s);
    const myRank = ranked.find((r) => r.id === p.id)?.rank ?? null;
    return {
      phase: s.phase,
      title: s.title,
      theme: s.theme,
      index: s.index,
      total: s.slides.length,
      slide: slide
        ? {
            id: slide.id,
            type: slide.type,
            question: slide.question,
            body: slide.body,
            options: slide.options,
            scaleMax: slide.scaleMax,
            scaleLabels: slide.scaleLabels,
            multi: slide.multi,
            graded: slide.graded,
            timer: slide.timer,
          }
        : null,
      serverNow: Date.now(),
      timerEndsAt: s.phase === 'open' ? s.timerEndsAt : null,
      myAnswer: mine ? mine.value : null,
      result:
        slide && revealed && isScored(slide)
          ? slide.type === 'type' || slide.type === 'buzz'
            ? { correct: !!mine?.correct, points: mine?.points ?? 0, ms: mine?.ms ?? null, accepted: (slide.accepted ?? []).filter(Boolean), explanation: slide.explanation }
            : slide.type === 'rank'
              ? { correct: !!mine?.correct, points: mine?.points ?? 0, ms: mine?.ms ?? null, answerText: slide.options.join(' → '), explanation: slide.explanation, fastest: this.isFastest(s, slide, p) }
            : { correct: !!mine?.correct, points: mine?.points ?? 0, ms: mine?.ms ?? null, correctIndex: slide.correct ?? -1, correctIndexes: correctSet(slide), explanation: slide.explanation, fastest: this.isFastest(s, slide, p) }
          : null,
      me: {
        nickname: p.nickname,
        avatar: p.avatar,
        score: p.score,
        rank: this.hasQuiz(s) ? myRank : null,
        prevRank: revealed && slide && isScored(slide) ? (this.roundRanking(s).find((r) => r.id === p.id)?.prevRank ?? null) : null,
        gained: revealed ? (this.gainedNow(s).get(p.id) ?? 0) : 0,
      },
      podium: s.phase === 'podium' || s.phase === 'ended' ? ranked.slice(0, 3) : null,
      lobby:
        s.phase === 'lobby'
          ? [...s.participants.values()].filter((x) => !x.kicked).slice(0, 200).map((x) => ({ id: x.id, nickname: x.nickname, avatar: x.avatar }))
          : null,
      recap: s.phase === 'podium' || s.phase === 'ended' ? this.recapFor(s, p) : null,
      confused: s.confused.has(p.id),
      buzz: slide?.type === 'buzz' ? this.playerBuzz(s, slide, p) : null,
      qa: this.qaList(s)
        .filter((q) => !q.hidden)
        .map((q): QaQuestion => ({
          id: q.id,
          text: q.text,
          votes: q.votes.size,
          answered: q.answered,
          mine: q.pid === p.id,
          voted: q.votes.has(p.id),
        })),
    };
  }

  private broadcastHost(s: Live) {
    this.io.to(`host:${s.id}`).emit('host:view', this.hostView(s));
  }

  private broadcast(s: Live) {
    this.broadcastHost(s);
    for (const p of s.participants.values()) {
      if (p.kicked) continue;
      const view = this.playerView(s, p);
      for (const sid of p.sockets) this.io.to(sid).emit('player:view', view);
    }
  }

  // ---------- Socket wiring ----------

  private onConnection(socket: Socket) {
    const isHost = isAuthed(socket.handshake.headers.cookie) || verifySocketToken(socket.handshake.auth?.token);

    socket.on('host:attach', async (sessionId: unknown, ack?: (r: { ok: boolean; error?: string }) => void) => {
      if (!isHost) return ack?.({ ok: false, error: 'Not logged in' });
      const s = typeof sessionId === 'string' ? await this.get(sessionId) : null;
      if (!s) return ack?.({ ok: false, error: 'Session not found' });
      socket.data.hostOf = s.id;
      await socket.join(`host:${s.id}`);
      ack?.({ ok: true });
      socket.emit('host:view', this.hostView(s));
    });

    socket.on('host:action', async (msg: { action?: string; participantId?: string }) => {
      if (!isHost || !socket.data.hostOf) return;
      const s = await this.get(socket.data.hostOf);
      if (!s || typeof msg?.action !== 'string') return;
      try {
        await this.hostAction(s, msg.action, msg);
      } catch (e) {
        console.error('[live] host action failed', e);
      }
    });

    socket.on(
      'player:join',
      async (msg: { code?: string; nickname?: string; token?: string }, ack?: (r: JoinOk | JoinErr) => void) => {
        if (typeof ack !== 'function') return;
        try {
          const sessionId = await this.findByCode(String(msg?.code ?? ''));
          const s = sessionId ? await this.get(sessionId) : null;
          if (!s || s.phase === 'ended') return ack({ ok: false, error: 'No live session with that code.' });
          ack(await this.join(s, socket, msg?.nickname, msg?.token));
        } catch (e) {
          console.error('[live] join failed', e);
          ack({ ok: false, error: 'Something went wrong. Try again.' });
        }
      },
    );

    socket.on('player:answer', async (msg: { index?: number; value?: unknown }, ack?: (r: { ok: boolean; error?: string }) => void) => {
      const s = socket.data.sessionId ? this.sessions.get(socket.data.sessionId) : undefined;
      const p = s?.participants.get(socket.data.participantId);
      if (!s || !p || p.kicked) return ack?.({ ok: false, error: 'Not in a session.' });
      const err = this.answer(s, p, msg?.index, msg?.value);
      ack?.(err ? { ok: false, error: err } : { ok: true });
    });

    socket.on('player:buzz', (msg: { index?: unknown; round?: unknown; ms?: unknown } | undefined, ack?: (r: { ok: boolean; error?: string }) => void) => {
      const s = socket.data.sessionId ? this.sessions.get(socket.data.sessionId) : undefined;
      const p = s?.participants.get(socket.data.participantId);
      const err = !s || !p || p.kicked ? 'Not in a session.' : this.buzz(s, p, msg ?? {});
      if (typeof ack === 'function') ack(err ? { ok: false, error: err } : { ok: true });
    });

    const player = () => {
      const s = socket.data.sessionId ? this.sessions.get(socket.data.sessionId) : undefined;
      const p = s?.participants.get(socket.data.participantId);
      return s && p && !p.kicked && s.phase !== 'ended' ? { s, p } : null;
    };

    socket.on('player:react', (emoji: unknown) => {
      const ctx = player();
      if (!ctx || !REACTIONS.includes(emoji as (typeof REACTIONS)[number])) return;
      const now = Date.now();
      if (now - (ctx.s.lastReaction.get(ctx.p.id) ?? 0) < REACTION_COOLDOWN_MS) return;
      ctx.s.lastReaction.set(ctx.p.id, now);
      this.io.to(`host:${ctx.s.id}`).emit('host:reaction', { emoji, id: `${ctx.p.id}-${now}`, nickname: ctx.p.nickname });
    });

    socket.on('player:confused', (on: unknown) => {
      const ctx = player();
      if (!ctx || ctx.s.index < 0) return;
      if (on) ctx.s.confused.add(ctx.p.id);
      else ctx.s.confused.delete(ctx.p.id);
      this.broadcastHost(ctx.s);
      for (const sid of ctx.p.sockets) this.io.to(sid).emit('player:view', this.playerView(ctx.s, ctx.p));
    });

    socket.on('player:ask', async (textRaw: unknown, ack?: (r: { ok: boolean; error?: string }) => void) => {
      const ctx = player();
      if (!ctx) return ack?.({ ok: false, error: 'Not in a session.' });
      const text = typeof textRaw === 'string' ? textRaw.replace(/\s+/g, ' ').trim() : '';
      if (text.length < 3) return ack?.({ ok: false, error: 'Write a little more.' });
      if (text.length > QA_MAX) return ack?.({ ok: false, error: `Keep it under ${QA_MAX} characters.` });
      if (isProfane(text)) return ack?.({ ok: false, error: 'Please rephrase your question.' });
      const now = Date.now();
      if (now - (ctx.s.lastQuestion.get(ctx.p.id) ?? 0) < QA_COOLDOWN_MS)
        return ack?.({ ok: false, error: 'Wait a few seconds before asking again.' });
      ctx.s.lastQuestion.set(ctx.p.id, now);
      const q: Qa = { id: id(), pid: ctx.p.id, text, hidden: false, answered: false, votes: new Set(), at: now };
      ctx.s.qa.set(q.id, q);
      this.db
        .query('INSERT INTO qa_questions (id, session_id, participant_id, text) VALUES ($1, $2, $3, $4)', [q.id, ctx.s.id, q.pid, q.text])
        .catch((e) => console.error('[live] qa save failed', e));
      ack?.({ ok: true });
      this.broadcast(ctx.s);
    });

    socket.on('player:vote', (questionId: unknown) => {
      const ctx = player();
      const q = ctx && typeof questionId === 'string' ? ctx.s.qa.get(questionId) : undefined;
      if (!ctx || !q || q.hidden || q.pid === ctx.p.id) return;
      const had = q.votes.has(ctx.p.id);
      if (had) q.votes.delete(ctx.p.id);
      else q.votes.add(ctx.p.id);
      this.db
        .query(
          had
            ? 'DELETE FROM qa_votes WHERE question_id = $1 AND participant_id = $2'
            : 'INSERT INTO qa_votes (question_id, participant_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [q.id, ctx.p.id],
        )
        .catch((e) => console.error('[live] vote save failed', e));
      this.broadcast(ctx.s);
    });

    socket.on('disconnect', () => {
      const s = socket.data.sessionId ? this.sessions.get(socket.data.sessionId) : undefined;
      const p = s?.participants.get(socket.data.participantId);
      if (s && p) {
        p.sockets.delete(socket.id);
        this.broadcastHost(s);
      }
    });
  }
}
