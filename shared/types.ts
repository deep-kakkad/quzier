// Types shared by the server and the browser.

export type SlideType =
  | 'mcq' // poll: pick one option
  | 'ynm' // poll: Yes / No / Maybe
  | 'scale' // poll: rate statements 1–5 or 1–10
  | 'rank' // poll: put items in order (graded = the listed order is the answer)
  | 'quiz' // scored: one correct option, or several with multi ('select all that apply')
  | 'tf' // scored: true / false
  | 'type' // scored: type the answer
  | 'buzz' // scored: first to buzz answers, the teacher marks it
  | 'draw' // poll: students sketch an answer
  | 'heading' // content: title + text
  | 'image'; // content: image + caption

export type ChartStyle = 'bars' | 'dots';

/** Visual themes for the projector, phones and editor preview. Defined in src/lib/themes.ts + index.css. */
export const THEME_IDS = ['paper', 'editorial', 'sorbet', 'chalk', 'midnight', 'ocean'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME: ThemeId = 'paper';
/** Number of avatar designs students are randomly given when they join. */
export const AVATAR_COUNT = 12;
/** A deck's join code stays valid this long after it was last used, unless extended. */
export const JOIN_CODE_HOURS = 48;

export interface ShareInfo {
  code: string;
  expiresAt: string;
}

export type JoinStatus = { live: true } | { live: false; waiting: true; title: string };

export interface Slide {
  id: string;
  type: SlideType;
  /** Question text; title for heading slides; caption for image slides. */
  question: string;
  /** Body text for heading slides. */
  body?: string;
  /** Answer options (mcq/quiz), statements (scale) or items (rank). Fixed for ynm and tf. */
  options: string[];
  /** Index of the correct option (quiz and tf only). For a multi quiz, the first of `corrects`. */
  correct?: number;
  /** Quiz slides: students pick every option that applies and must match `corrects` exactly. */
  multi?: boolean;
  /** Every correct option index for a multi quiz. */
  corrects?: number[];
  /** Rank slides: scored, the correct order being the order the items are listed in. Students see them shuffled. */
  graded?: boolean;
  /** Accepted answers for 'type' slides. Matching ignores case, accents, spaces and punctuation. */
  accepted?: string[];
  /** Quiz slides: one or two sentences shown on students' phones after the reveal. */
  explanation?: string;
  /** Highest rating for 'scale' slides (lowest is 1). */
  scaleMax?: 5 | 10;
  /** Labels for the low and high end of a 'scale' slide, e.g. ["Disagree", "Agree"]. */
  scaleLabels?: [string, string];
  /** Image for 'image' slides: an https URL or a data: URL uploaded from the editor. */
  imageUrl?: string;
  /** Result chart for choice slides. */
  chart?: ChartStyle;
  /** Quiz slides: faster correct answers earn more points (default on). Off = full points for every correct answer. */
  speedBonus?: boolean;
  /** Most points a correct answer can earn (default 1000). */
  points?: number;
  /** Buzzer slides: seconds a student has once it is their turn (default 10). */
  answerTime?: number;
  /** Buzzer slides: answered out loud and marked by the teacher (default), or typed and marked by the app. */
  answerBy?: 'voice' | 'phone';
  /** Buzzer slides: after a wrong answer, the next in line gets the turn (default) or everyone left buzzes again. */
  afterWrong?: 'next' | 'again';
  /** Buzzer slides: how much of the points a wrong answer takes off (default none). */
  wrongCost?: 'none' | 'half' | 'all';
  /** Buzzer slides: whoever wins this one can't buzz on the next buzzer slide. */
  winnerSitsOut?: boolean;
  /** Seconds before voting closes automatically. 0 = no timer. */
  timer: number;
}

export interface Folder {
  id: string;
  name: string;
}

export interface Presentation {
  id: string;
  title: string;
  folderId: string | null;
  theme: ThemeId;
  slides: Slide[];
  updatedAt: string;
}

export interface PresentationSummary {
  id: string;
  title: string;
  folderId: string | null;
  slideCount: number;
  updatedAt: string;
  sessionCount: number;
  /** For the dashboard thumbnail. */
  firstSlide: { type: SlideType; question: string } | null;
  types: SlideType[];
  theme: ThemeId;
  /** Anyone with the public link can play it. */
  isPublic: boolean;
}

export const SLIDE_LABELS: Record<SlideType, string> = {
  mcq: 'Multiple choice',
  ynm: 'Yes / No / Maybe',
  scale: 'Rating scale',
  rank: 'Ranking',
  quiz: 'Quiz',
  tf: 'True / False',
  type: 'Type the answer',
  buzz: 'Buzzer',
  draw: 'Sketch',
  heading: 'Heading',
  image: 'Image',
};

export const isInteractive = (t: SlideType) => t !== 'heading' && t !== 'image';
export const isQuiz = (t: SlideType) => t === 'quiz' || t === 'tf' || t === 'type' || t === 'buzz';
/** Scored slides: quiz types, plus a multiple-choice poll with a correct answer set ("graded"). */
export const isScored = (s: { type: SlideType; correct?: number; graded?: boolean }) => isQuiz(s.type) || (s.type === 'mcq' && typeof s.correct === 'number') || (s.type === 'rank' && !!s.graded);
/** All correct option indexes of a choice slide (empty for polls). */
export const correctSet = (s: { type: SlideType; correct?: number; multi?: boolean; corrects?: number[] }): number[] =>
  s.type === 'quiz' && s.multi ? [...(s.corrects ?? [])] : typeof s.correct === 'number' ? [s.correct] : [];
/** Students pick several options on this slide. */
export const isMulti = (s: { type: SlideType; multi?: boolean }) => s.type === 'quiz' && !!s.multi;
/** Slides answered by picking one option, shown as bars or dots. */
export const isChoice = (t: SlideType) => t === 'mcq' || t === 'ynm' || t === 'quiz' || t === 'tf';

export const TIMER_CHOICES = [0, 5, 10, 15, 20, 25, 30, 45, 60, 90, 120];
export const DEFAULT_POINTS = 1000;
export const POINT_CHOICES = Array.from({ length: 20 }, (_, i) => (i + 1) * 100);
export const MAX_IMAGE_CHARS = 1_500_000; // ~1.1 MB image as a data URL

export function newSlide(type: SlideType, id: string): Slide {
  switch (type) {
    case 'mcq':
      return { id, type, question: '', options: ['', ''], timer: 0, chart: 'bars' };
    case 'ynm':
      return { id, type, question: '', options: ['Yes', 'No', 'Maybe'], timer: 0, chart: 'bars' };
    case 'scale':
      return { id, type, question: '', options: [''], scaleMax: 5, scaleLabels: ['Strongly disagree', 'Strongly agree'], timer: 0 };
    case 'rank':
      return { id, type, question: '', options: ['', '', ''], timer: 0 };
    case 'quiz':
      return { id, type, question: '', options: ['', '', '', ''], correct: 0, timer: 20, chart: 'bars' };
    case 'tf':
      return { id, type, question: '', options: ['True', 'False'], correct: 0, timer: 20, chart: 'bars' };
    case 'type':
      return { id, type, question: '', options: [], accepted: [''], timer: 30 };
    case 'buzz':
      return { id, type, question: '', options: [], accepted: [''], timer: 0 };
    case 'heading':
      return { id, type, question: '', body: '', options: [], timer: 0 };
    case 'image':
      return { id, type, question: '', options: [], imageUrl: '', timer: 0 };
    case 'draw':
      return { id, type, question: '', options: [], timer: 0 };
  }
}

// ---------- Answers and results ----------

/** What a student submits: an option index (choice), ratings (scale), an order (rank) or text (type). */
export type AnswerValue = number | number[] | string;

export type BuzzStatus = 'line' | 'up' | 'right' | 'wrong' | 'skipped';

/** One student on a buzzer question, as the teacher sees them. */
export interface BuzzEntry {
  id: string;
  nickname: string;
  avatar: number;
  /** How long after the buzzers lit up they pressed. */
  ms: number;
  status: BuzzStatus;
  points: number;
  said?: string;
  connected: boolean;
}

export type SlideResult =
  | { kind: 'buzz'; entries: BuzzEntry[] }
  | { kind: 'choice'; counts: number[] }
  | { kind: 'scale'; max: number; averages: (number | null)[]; dist: number[][] }
  | { kind: 'rank'; avgRank: (number | null)[]; order: number[] }
  | { kind: 'text'; correctCount: number; total: number; groups: TextGroup[] }
  | { kind: 'draw'; items: { id: string; nickname: string; avatar: number }[] };

/** Sketch answers are PNG data URLs; kept small enough to store with the answer. */
export const MAX_SKETCH_CHARS = 160_000;

export interface TextGroup {
  key: string; // normalised text
  text: string; // most common spelling
  count: number;
  correct: boolean;
  hidden: boolean;
}

// ---------- Live session views ----------

export type Phase =
  | 'lobby' // waiting for the teacher to start
  | 'open' // accepting answers
  | 'closed' // voting closed, results hidden
  | 'revealed' // results shown
  | 'correct' // who got the quiz question right, fastest first
  | 'leaderboard' // top 10 after a quiz question, with this round's points
  | 'podium' // final top 3
  | 'ended';

/** A slide as students see it: never includes the correct answer before reveal. */
export interface PublicSlide {
  id: string;
  type: SlideType;
  question: string;
  body?: string;
  options: string[];
  scaleMax?: number;
  scaleLabels?: [string, string];
  imageUrl?: string;
  /** Quiz: pick every option that applies. */
  multi?: boolean;
  /** Rank: scored; items arrive shuffled. */
  graded?: boolean;
  timer: number;
}

/** One quiz question as the student experienced it; for the end-of-lesson recap. */
export interface RecapItem {
  question: string;
  correct: boolean | null;
  myAnswer: string | null;
  correctAnswer: string;
  explanation?: string;
  points: number;
  ms: number | null;
  /** This student answered correctly before anyone else. */
  fastest: boolean;
  /** A buzzer question this student had a turn on. */
  buzzed?: boolean;
}

export interface RankEntry {
  id: string;
  nickname: string;
  avatar: number;
  score: number;
  rank: number;
  /** Leaderboard after a question: points from that question and the position before it. */
  gained?: number;
  prevRank?: number;
  /** Consecutive correct answers up to the current question. */
  streak?: number;
}

/** Correct answers to the current quiz question, fastest first. */
export interface RoundSummary {
  correct: { id: string; nickname: string; avatar: number; ms: number; points: number }[];
  wrong: number;
  missed: number;
  speedBonus: boolean;
}

export const REACTIONS = ['👍', '❤️', '😂', '😮'] as const;
export type Reaction = (typeof REACTIONS)[number];

export interface QaQuestion {
  id: string;
  text: string;
  votes: number;
  answered: boolean;
  /** Host view only. */
  hidden?: boolean;
  author?: string;
  /** Player view only. */
  mine?: boolean;
  voted?: boolean;
}

/** Shown on the projector when a session ends. */
export interface EndSummary {
  joined: number;
  /** Average share of joined students who answered each interactive slide, 0–100. */
  participation: number | null;
  /** Average % correct across quiz slides. */
  accuracy: number | null;
  hardest: { question: string; correctPct: number } | null;
  easiest: { question: string; correctPct: number } | null;
  topQuestion: { text: string; votes: number; author: string } | null;
  questionsAsked: number;
}

export interface HostView {
  sessionId: string;
  code: string;
  title: string;
  theme: ThemeId;
  phase: Phase;
  index: number;
  total: number;
  slide: Slide | null;
  serverNow: number;
  timerEndsAt: number | null;
  participants: { id: string; nickname: string; avatar: number; connected: boolean; score: number }[];
  answered: number;
  /** Aggregated answers. Only present once revealed. */
  result: SlideResult | null;
  leaderboard: RankEntry[] | null;
  round: RoundSummary | null;
  hasQuiz: boolean;
  /** Buzzer slides only. */
  buzz: {
    /** Whoever is up (or won) first, then the line in order, then those who are out. */
    entries: BuzzEntry[];
    upEndsAt: number | null;
    over: 'right' | 'answer' | null;
    round: number;
    /** Connected students who can still buzz. */
    canBuzz: number;
  } | null;
  /** Students who pressed "I'm confused" on the current slide. */
  confused: number;
  qa: QaQuestion[];
  qaOpen: boolean;
  summary: EndSummary | null;
}

export interface PlayerView {
  phase: Phase;
  title: string;
  theme: ThemeId;
  index: number;
  total: number;
  slide: PublicSlide | null;
  serverNow: number;
  timerEndsAt: number | null;
  /** This student's answer on the current slide, if any. */
  myAnswer: AnswerValue | null;
  /** Filled in after reveal on quiz slides. */
  result: { correct: boolean; points: number; ms: number | null; correctIndex?: number; correctIndexes?: number[]; accepted?: string[]; /** Graded rank: the right order, as text. */ answerText?: string; explanation?: string; fastest?: boolean } | null;
  /** Everyone in the room, while in the lobby (so the phone can show who's here). */
  lobby: { id: string; nickname: string; avatar: number }[] | null;
  /** Personal recap of quiz questions, once the session is over. */
  recap: RecapItem[] | null;
  me: { nickname: string; avatar: number; score: number; rank: number | null; prevRank: number | null; gained: number };
  podium: RankEntry[] | null;
  confused: boolean;
  qa: QaQuestion[];
  /** Buzzer slides only. */
  buzz: PlayerBuzz | null;
}

export interface PlayerBuzz {
  /** 'ready' = can buzz; 'sitout' = won the last one and waits this one out. */
  me: BuzzStatus | 'ready' | 'sitout';
  /** Changes when the buzzers light up again. */
  round: number;
  /** Place in line, counting whoever is answering as 1st. */
  pos: number | null;
  ms: number | null;
  /** How far behind whoever is answering this student pressed. */
  behind: number | null;
  /** Points won or lost on this question. */
  points: number;
  /** Who is answering now. */
  up: string | null;
  upEndsAt: number | null;
  winner: string | null;
  over: 'right' | 'answer' | null;
  /** Answers are typed on the phone. */
  typed: boolean;
}

export interface JoinOk {
  ok: true;
  participantId: string;
  token: string;
  nickname: string;
  avatar: number;
}
export interface JoinErr {
  ok: false;
  error: string;
}

export interface SessionSummary {
  id: string;
  presentationId: string;
  title: string;
  code: string;
  startedAt: string;
  endedAt: string | null;
  participants: number;
}

export interface SessionResults {
  id: string;
  title: string;
  startedAt: string;
  endedAt: string | null;
  slides: Slide[];
  questions: {
    slideId: string;
    result: SlideResult;
    responses: number;
    correctPct: number | null;
    avgMs: number | null;
  }[];
  students: {
    id: string;
    nickname: string;
    score: number;
    rank: number;
    correct: number;
    /** Buzzer questions won. */
    buzzWins: number;
    answered: number;
  }[];
  qa: { text: string; votes: number; answered: boolean; author: string }[];
}

/**
 * Display order of a graded ranking's items: a shuffle seeded by the slide id, so the screen,
 * the editor preview and every phone agree, and the listed (correct) order is never shown.
 */
export function displayOrder(slide: { id: string; type: SlideType; graded?: boolean; options: string[] }): number[] {
  const idx = slide.options.map((_, i) => i);
  if (!isScored(slide) || slide.type !== 'rank' || idx.length < 2) return idx;
  let h = 2166136261;
  for (const ch of slide.id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  if (idx.every((x, i) => x === i)) [idx[0], idx[idx.length - 1]] = [idx[idx.length - 1], idx[0]];
  return idx;
}
