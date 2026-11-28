import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { timeAgo } from '../lib/hooks';
import Logo from '../components/Logo';
import { newSlide, type PresentationSummary, type SessionSummary, type Slide } from '../../shared/types';

const uid = () => crypto.randomUUID();

function sampleSlides(): Slide[] {
  return [
    { ...newSlide('heading', uid()), question: 'Welcome to ClassPulse', body: 'Join on your phone with the code on screen.' },
    { ...newSlide('ynm', uid()), question: 'Did you finish the reading for today?' },
    { ...newSlide('mcq', uid()), question: 'Which topic should we review first?', options: ['Fractions', 'Decimals', 'Percentages'] },
    { ...newSlide('quiz', uid()), question: 'What is 25% of 80?', options: ['15', '20', '25', '40'], correct: 1 },
    { ...newSlide('tf', uid()), question: '0.5 is the same as 1/2.', correct: 0 },
    { ...newSlide('quiz', uid()), question: 'Which is the largest?', options: ['0.7', '3/5', '65%', '0.66'], correct: 0 },
  ];
}

export default function Dashboard() {
  const [items, setItems] = useState<PresentationSummary[] | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const nav = useNavigate();

  const load = () => {
    api<PresentationSummary[]>('/presentations').then(setItems);
    api<SessionSummary[]>('/sessions').then(setSessions);
  };
  useEffect(load, []);

  async function create(sample = false) {
    setBusy('new');
    const body = sample ? { title: 'Sample: Fractions review', slides: sampleSlides() } : { title: 'Untitled presentation', slides: [newSlide('mcq', uid())] };
    const { id } = await api<{ id: string }>('/presentations', { body });
    nav(`/edit/${id}`);
  }

  async function present(id: string) {
    setBusy(id);
    try {
      const { sessionId } = await api<{ sessionId: string }>(`/presentations/${id}/sessions`, { body: {} });
      nav(`/present/${sessionId}`);
    } catch (e) {
      alert((e as Error).message);
      setBusy(null);
    }
  }

  async function remove(p: PresentationSummary) {
    if (!confirm(`Delete “${p.title}”? Past session results are kept.`)) return;
    await api(`/presentations/${p.id}`, { method: 'DELETE' });
    load();
  }

  async function removeSession(s: SessionSummary) {
    if (!confirm(`Delete the results of this session (${new Date(s.startedAt).toLocaleString()})?`)) return;
    await api(`/sessions/${s.id}`, { method: 'DELETE' });
    load();
  }

  async function logout() {
    await api('/logout', { body: {} });
    nav('/login');
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-950/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Logo className="text-lg" />
          <div className="flex items-center gap-2">
            <button className="btn-primary" onClick={() => create()} disabled={busy === 'new'}>
              <span className="text-lg leading-none">+</span> New presentation
            </button>
            <button className="btn-ghost" onClick={logout}>Log out</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <h1 className="mb-4 text-xl font-bold">Presentations</h1>
        {items === null ? (
          <p className="text-slate-400">Loading…</p>
        ) : items.length === 0 ? (
          <div className="card flex flex-col items-center gap-4 px-6 py-14 text-center">
            <p className="text-lg font-semibold">No presentations yet</p>
            <p className="max-w-md text-sm text-slate-500">Create a deck of polls and quizzes, then press Present. Students join on their phones with a code.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <button className="btn-primary" onClick={() => create()}>Create presentation</button>
              <button className="btn-secondary" onClick={() => create(true)}>Start from a sample quiz</button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((p) => (
              <div key={p.id} className="card group flex flex-col p-5 transition hover:shadow-md">
                <Link to={`/edit/${p.id}`} className="mb-4 block flex-1">
                  <div className="mb-3 flex aspect-video items-center justify-center rounded-xl bg-gradient-to-br from-brand-50 to-white p-4 text-center font-semibold text-slate-700 dark:from-slate-800 dark:to-slate-900 dark:text-slate-200">
                    <span className="line-clamp-3">{p.title}</span>
                  </div>
                  <h2 className="truncate font-semibold group-hover:text-brand-600">{p.title}</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {p.slideCount} slide{p.slideCount === 1 ? '' : 's'} · edited {timeAgo(p.updatedAt)}
                    {p.sessionCount > 0 && ` · ran ${p.sessionCount}×`}
                  </p>
                </Link>
                <div className="flex items-center gap-2">
                  <button className="btn-primary flex-1" onClick={() => present(p.id)} disabled={busy === p.id || p.slideCount === 0}>
                    ▶ Present
                  </button>
                  <Link to={`/edit/${p.id}`} className="btn-secondary">Edit</Link>
                  <button className="btn-danger px-3" onClick={() => remove(p)} aria-label={`Delete ${p.title}`} title="Delete">
                    🗑
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {sessions.length > 0 && (
          <section className="mt-12">
            <h2 className="mb-4 text-xl font-bold">Past sessions</h2>
            <div className="card divide-y divide-slate-100 dark:divide-slate-800">
              {sessions.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{s.title}</p>
                    <p className="text-xs text-slate-500">
                      {new Date(s.startedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · {s.participants} student{s.participants === 1 ? '' : 's'}
                      {!s.endedAt && <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">Live · {s.code}</span>}
                    </p>
                  </div>
                  {!s.endedAt && <Link to={`/present/${s.id}`} className="btn-secondary">Resume</Link>}
                  <Link to={`/results/${s.id}`} className="btn-ghost">Results</Link>
                  <button className="btn-danger px-3" onClick={() => removeSession(s)} aria-label="Delete session" title="Delete">🗑</button>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
