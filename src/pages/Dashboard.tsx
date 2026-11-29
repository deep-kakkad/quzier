import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { timeAgo } from '../lib/hooks';
import Logo from '../components/Logo';
import { newSlide, type Folder, type PresentationSummary, type SessionSummary, type Slide } from '../../shared/types';

const uid = () => crypto.randomUUID();
const FOLDER_KEY = 'classpulse:folder';

function sampleSlides(): Slide[] {
  return [
    { ...newSlide('heading', uid()), question: 'Welcome to ClassPulse', body: 'Join on your phone with the code on screen.' },
    { ...newSlide('ynm', uid()), question: 'Did you finish the reading for today?' },
    { ...newSlide('scale', uid()), question: 'How confident do you feel?', options: ['Fractions', 'Decimals', 'Percentages'], scaleLabels: ['Not at all', 'Very'] },
    { ...newSlide('quiz', uid()), question: 'What is 25% of 80?', options: ['15', '20', '25', '40'], correct: 1 },
    { ...newSlide('tf', uid()), question: '0.5 is the same as 1/2.', correct: 0, chart: 'dots' },
    { ...newSlide('type', uid()), question: 'Write 3/4 as a percentage.', accepted: ['75%', '75', '75 percent'] },
    { ...newSlide('rank', uid()), question: 'Which topic should we review first?', options: ['Fractions', 'Decimals', 'Percentages'] },
  ];
}

const readFolder = () => {
  try {
    return localStorage.getItem(FOLDER_KEY) ?? 'all';
  } catch {
    return 'all';
  }
};

export default function Dashboard() {
  const [items, setItems] = useState<PresentationSummary[] | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [current, setCurrent] = useState<string>(readFolder); // 'all' | folder id
  const [busy, setBusy] = useState<string | null>(null);
  const nav = useNavigate();

  const load = () => {
    api<PresentationSummary[]>('/presentations').then(setItems);
    api<Folder[]>('/folders').then((f) => {
      setFolders(f);
      setCurrent((c) => (c === 'all' || f.some((x) => x.id === c) ? c : 'all'));
    });
    api<SessionSummary[]>('/sessions').then(setSessions);
  };
  useEffect(load, []);
  useEffect(() => {
    try {
      localStorage.setItem(FOLDER_KEY, current);
    } catch {
      /* ignore */
    }
  }, [current]);

  const folderId = current === 'all' ? null : current;
  const visible = (items ?? []).filter((p) => current === 'all' || p.folderId === current);

  async function create(sample = false) {
    setBusy('new');
    const body = sample
      ? { title: 'Sample: Fractions review', slides: sampleSlides(), folderId }
      : { title: 'Untitled presentation', slides: [newSlide('mcq', uid())], folderId };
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

  async function duplicate(p: PresentationSummary) {
    await api(`/presentations/${p.id}/duplicate`, { body: {} });
    load();
  }

  async function move(p: PresentationSummary, to: string | null) {
    await api(`/presentations/${p.id}`, { method: 'PATCH', body: { folderId: to } });
    load();
  }

  async function remove(p: PresentationSummary) {
    if (!confirm(`Delete “${p.title}”? Past session results are kept.`)) return;
    await api(`/presentations/${p.id}`, { method: 'DELETE' });
    load();
  }

  async function newFolder() {
    const name = prompt('Folder name (e.g. a course or class)')?.trim();
    if (!name) return;
    const f = await api<Folder>('/folders', { body: { name } });
    setCurrent(f.id);
    load();
  }

  async function renameFolder(f: Folder) {
    const name = prompt('Rename folder', f.name)?.trim();
    if (!name || name === f.name) return;
    await api(`/folders/${f.id}`, { method: 'PATCH', body: { name } });
    load();
  }

  async function deleteFolder(f: Folder) {
    if (!confirm(`Delete the folder “${f.name}”? Its presentations are kept and move to All presentations.`)) return;
    await api(`/folders/${f.id}`, { method: 'DELETE' });
    setCurrent('all');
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

  const count = (id: string | null) => (items ?? []).filter((p) => id === null || p.folderId === id).length;
  const currentFolder = folders.find((f) => f.id === current);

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
        <div className="flex flex-col gap-6 md:flex-row">
          {/* Folders */}
          <nav aria-label="Folders" className="flex shrink-0 gap-1 overflow-x-auto md:w-52 md:flex-col">
            <FolderButton active={current === 'all'} onClick={() => setCurrent('all')} label="All presentations" n={count(null)} />
            {folders.map((f) => (
              <FolderButton key={f.id} active={current === f.id} onClick={() => setCurrent(f.id)} label={f.name} n={count(f.id)} icon="📁" />
            ))}
            <button className="btn-ghost shrink-0 justify-start text-brand-600" onClick={newFolder}>+ New folder</button>
          </nav>

          <section className="min-w-0 flex-1">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold">{currentFolder ? currentFolder.name : 'Presentations'}</h1>
              {currentFolder && (
                <>
                  <button className="btn-ghost px-2 text-sm" onClick={() => renameFolder(currentFolder)}>Rename</button>
                  <button className="btn-danger px-2 text-sm" onClick={() => deleteFolder(currentFolder)}>Delete folder</button>
                </>
              )}
            </div>

            {items === null ? (
              <p className="text-slate-400">Loading…</p>
            ) : visible.length === 0 ? (
              <div className="card flex flex-col items-center gap-4 px-6 py-14 text-center">
                <p className="text-lg font-semibold">{currentFolder ? 'This folder is empty' : 'No presentations yet'}</p>
                <p className="max-w-md text-sm text-slate-500">Create a deck of polls and quizzes, then press Present. Students join on their phones with a code.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button className="btn-primary" onClick={() => create()}>Create presentation</button>
                  <button className="btn-secondary" onClick={() => create(true)}>Start from a sample quiz</button>
                </div>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {visible.map((p) => (
                  <div key={p.id} className="card group flex flex-col p-5 transition hover:shadow-md">
                    <Link to={`/edit/${p.id}`} className="mb-4 block flex-1">
                      <div className="mb-3 flex aspect-video items-center justify-center rounded-xl bg-gradient-to-br from-brand-50 to-white p-4 text-center font-semibold text-slate-700 dark:from-slate-800 dark:to-slate-900 dark:text-slate-200">
                        <span className="line-clamp-3">{p.title}</span>
                      </div>
                      <h2 className="truncate font-semibold group-hover:text-brand-600">{p.title}</h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {p.slideCount} slide{p.slideCount === 1 ? '' : 's'} · edited {timeAgo(p.updatedAt)}
                        {p.sessionCount > 0 && ` · ran ${p.sessionCount}×`}
                        {current === 'all' && p.folderId && ` · 📁 ${folders.find((f) => f.id === p.folderId)?.name ?? ''}`}
                      </p>
                    </Link>
                    <div className="flex items-center gap-2">
                      <button className="btn-primary flex-1" onClick={() => present(p.id)} disabled={busy === p.id || p.slideCount === 0}>
                        ▶ Present
                      </button>
                      <Link to={`/edit/${p.id}`} className="btn-secondary">Edit</Link>
                      <CardMenu
                        title={p.title}
                        folders={folders}
                        folderId={p.folderId}
                        onDuplicate={() => duplicate(p)}
                        onMove={(to) => move(p, to)}
                        onDelete={() => remove(p)}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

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

function FolderButton({ active, onClick, label, n, icon }: { active: boolean; onClick: () => void; label: string; n: number; icon?: string }) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${
        active ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-100' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
      }`}
    >
      {icon && <span>{icon}</span>}
      <span className="max-w-40 flex-1 truncate">{label}</span>
      <span className="text-xs text-slate-400 tabular-nums">{n}</span>
    </button>
  );
}

function CardMenu({
  title, folders, folderId, onDuplicate, onMove, onDelete,
}: {
  title: string;
  folders: Folder[];
  folderId: string | null;
  onDuplicate: () => void;
  onMove: (to: string | null) => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const item = 'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800';
  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost px-3" onClick={() => setOpen((o) => !o)} aria-label={`More actions for ${title}`} aria-expanded={open}>⋯</button>
      {open && (
        <div className="absolute right-0 bottom-full z-20 mb-2 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900" role="menu">
          <button className={item} role="menuitem" onClick={() => { setOpen(false); onDuplicate(); }}>⧉ Duplicate</button>
          <p className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Move to</p>
          <button className={item} role="menuitem" disabled={folderId === null} onClick={() => { setOpen(false); onMove(null); }}>
            {folderId === null ? '✓' : '·'} No folder
          </button>
          {folders.map((f) => (
            <button key={f.id} className={item} role="menuitem" disabled={folderId === f.id} onClick={() => { setOpen(false); onMove(f.id); }}>
              {folderId === f.id ? '✓' : '📁'} <span className="truncate">{f.name}</span>
            </button>
          ))}
          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
          <button className={`${item} text-red-600`} role="menuitem" onClick={() => { setOpen(false); onDelete(); }}>🗑 Delete</button>
        </div>
      )}
    </div>
  );
}
