// Types shared by the server and the browser.

export type SlideType = 'mcq' | 'ynm' | 'quiz' | 'tf' | 'heading';

export interface Slide {
  id: string;
  type: SlideType;
  /** Question text, or the title for heading slides. */
  question: string;
  /** Body text for heading slides. */
  body?: string;
  /** Answer options. Fixed for ynm (Yes/No/Maybe) and tf (True/False). */
  options: string[];
  /** Index of the correct option (quiz and tf only). */
  correct?: number;
  /** Seconds before voting closes automatically. 0 = no timer. */
  timer: number;
}

export interface Presentation {
  id: string;
  title: string;
  slides: Slide[];
  updatedAt: string;
}

export interface PresentationSummary {
  id: string;
  title: string;
  slideCount: number;
  updatedAt: string;
  sessionCount: number;
}

export const SLIDE_LABELS: Record<SlideType, string> = {
  mcq: 'Multiple choice',
  ynm: 'Yes / No / Maybe',
  quiz: 'Quiz',
  tf: 'True / False',
  heading: 'Heading',
};

export const isInteractive = (t: SlideType) => t !== 'heading';
export const isQuiz = (t: SlideType) => t === 'quiz' || t === 'tf';

export const TIMER_CHOICES = [0, 10, 20, 30, 60];

export function newSlide(type: SlideType, id: string): Slide {
  switch (type) {
    case 'mcq':
      return { id, type, question: '', options: ['', ''], timer: 0 };
    case 'ynm':
      return { id, type, question: '', options: ['Yes', 'No', 'Maybe'], timer: 0 };
    case 'quiz':
      return { id, type, question: '', options: ['', '', '', ''], correct: 0, timer: 20 };
    case 'tf':
      return { id, type, question: '', options: ['True', 'False'], correct: 0, timer: 20 };
    case 'heading':
      return { id, type, question: '', body: '', options: [], timer: 0 };
  }
}

// ---------- Live session views ----------

export type Phase =
  | 'lobby' // waiting for the teacher to start
  | 'open' // accepting answers
  | 'closed' // voting closed, results hidden
  | 'revealed' // results shown
  | 'leaderboard' // top 5 after a quiz question
  | 'podium' // final top 3
  | 'ended';

/** A slide as students see it: never includes the correct answer before reveal. */
export interface PublicSlide {
  id: string;
  type: SlideType;
  question: string;
  body?: string;
  options: string[];
  timer: number;
}

export interface RankEntry {
  id: string;
  nickname: string;
  score: number;
  rank: number;
}

export interface HostView {
  sessionId: string;
  code: string;
  title: string;
  phase: Phase;
  index: number;
  total: number;
  slide: Slide | null;
  serverNow: number;
  timerEndsAt: number | null;
  participants: { id: string; nickname: string; connected: boolean; score: number }[];
  answered: number;
  /** Votes per option. Only present once revealed. */
  tally: number[] | null;
  leaderboard: RankEntry[] | null;
  hasQuiz: boolean;
}

export interface PlayerView {
  phase: Phase;
  title: string;
  index: number;
  total: number;
  slide: PublicSlide | null;
  serverNow: number;
  timerEndsAt: number | null;
  /** The option index this student chose on the current slide, if any. */
  myAnswer: number | null;
  /** Filled in after reveal on quiz slides. */
  result: { correct: boolean; points: number; correctIndex: number } | null;
  me: { nickname: string; score: number; rank: number | null };
  podium: RankEntry[] | null;
}

export interface JoinOk {
  ok: true;
  participantId: string;
  token: string;
  nickname: string;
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
    tally: number[];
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
    answered: number;
  }[];
}
