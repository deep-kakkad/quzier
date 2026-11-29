import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { timeAgo } from '../lib/hooks';
import Logo from '../components/Logo';
import { Check, Copy, Folder as FolderIcon, FolderInput, LayoutGrid, LogOut, MoreHorizontal, Play, Plus, Trash2 } from 'lucide-react';
import { SLIDE_ICONS } from '../lib/slideIcons';
import { SLIDE_LABELS, newSlide, type Folder, type PresentationSummary, type SessionSummary, type Slide } from '../../shared/types';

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
      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/80 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Logo className="text-lg" />
          <div className="flex items-center gap-2">
            <button className="btn-primary" onClick={() => create()} disabled={busy === 'new'}>
              <Plus className="h-4 w-4" /> New presentation
            </button>
            <button className="btn-ghost" onClick={logout} aria-label="Log out" title="Log out"><LogOut className="h-4 w-4" /></button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-6 md:flex-row">
          {/* Folders */}
          <nav aria-label="Folders" className="flex shrink-0 gap-1 overflow-x-auto md:w-52 md:flex-col">
            <FolderButton active={current === 'all'} onClick={() => setCurrent('all')} label="All presentations" n={count(null)} icon={<LayoutGrid className="h-4 w-4" />} />
            {folders.map((f) => (
              <FolderButton key={f.id} active={current === f.id} onClick={() => setCurrent(f.id)} label={f.name} n={count(f.id)} icon={<FolderIcon className="h-4 w-4" />} />
            ))}
            <button className="btn-ghost shrink-0 justify-start" onClick={newFolder}><Plus className="h-4 w-4" /> New folder</button>
          </nav>

          <section className="min-w-0 flex-1">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight">{currentFolder ? currentFolder.name : 'All presentations'}</h1>
              {currentFolder && (
                <>
                  <button className="btn-ghost px-2 text-sm" onClick={() => renameFolder(currentFolder)}>Rename</button>
                  <button className="btn-danger px-2 text-sm" onClick={() => deleteFolder(currentFolder)}>Delete folder</button>
                </>
              )}
            </div>

            {items === null ? (
              <p className="text-zinc-400">Loading…</p>
            ) : visible.length === 0 ? (
              <div className="card flex flex-col items-center gap-4 px-6 py-14 text-center">
                <p className="text-lg font-medium">{currentFolder ? 'This folder is empty' : 'No presentations yet'}</p>
                <p className="max-w-md text-sm text-zinc-500">Create a deck of polls and quizzes, then press Present. Students join on their phones with a code.</p>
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
                      <DeckThumb deck={p} />
                      <h2 className="truncate font-medium">{p.title}</h2>
                      <p className="mt-0.5 text-xs text-zinc-500">
                        {p.slideCount} slide{p.slideCount === 1 ? '' : 's'} · edited {timeAgo(p.updatedAt)}
                        {p.sessionCount > 0 && ` · ran ${p.sessionCount}×`}
                        {current === 'all' && p.folderId && ` · ${folders.find((f) => f.id === p.folderId)?.name ?? ''}`}
                      </p>
                    </Link>
                    <div className="flex items-center gap-2">
                      <button className="btn-primary flex-1" onClick={() => present(p.id)} disabled={busy === p.id || p.slideCount === 0}>
                        <Play className="h-3.5 w-3.5 fill-current" /> Present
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
            <h2 className="mb-4 text-lg font-semibold tracking-tight">Past sessions</h2>
            <div className="card divide-y divide-zinc-100 dark:divide-zinc-800">
              {sessions.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{s.title}</p>
                    <p className="text-xs text-zinc-500">
                      {new Date(s.startedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · {s.participants} student{s.participants === 1 ? '' : 's'}
                      {!s.endedAt && <span className="num ml-2 rounded-md bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900">Live · {s.code}</span>}
                    </p>
                  </div>
                  {!s.endedAt && <Link to={`/present/${s.id}`} className="btn-secondary">Resume</Link>}
                  <Link to={`/results/${s.id}`} className="btn-ghost">Results</Link>
                  <button className="btn-danger px-3" onClick={() => removeSession(s)} aria-label="Delete session" title="Delete"><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function FolderButton({ active, onClick, label, n, icon }: { active: boolean; onClick: () => void; label: string; n: number; icon?: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${
        active ? 'bg-white font-medium text-zinc-900 shadow-xs ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-white dark:ring-zinc-800' : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900'
      }`}
    >
      {icon && <span className="text-zinc-400">{icon}</span>}
      <span className="max-w-40 flex-1 truncate">{label}</span>
      <span className="text-xs text-zinc-400 tabular-nums">{n}</span>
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
  const item = 'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-zinc-100 disabled:opacity-60 disabled:hover:bg-transparent dark:hover:bg-zinc-800';
  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost px-2.5" onClick={() => setOpen((o) => !o)} aria-label={`More actions for ${title}`} aria-expanded={open}><MoreHorizontal className="h-4 w-4" /></button>
      {open && (
        <div className="absolute right-0 bottom-full z-20 mb-2 w-56 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-pop dark:border-zinc-700 dark:bg-zinc-900" role="menu">
          <button className={item} role="menuitem" onClick={() => { setOpen(false); onDuplicate(); }}><Copy className="h-4 w-4 text-zinc-400" /> Duplicate</button>
          <p className="eyebrow px-2.5 pt-2 pb-1">Move to</p>
          <button className={item} role="menuitem" disabled={folderId === null} onClick={() => { setOpen(false); onMove(null); }}>
            {folderId === null ? <Check className="h-4 w-4" /> : <FolderInput className="h-4 w-4 text-zinc-400" />} No folder
          </button>
          {folders.map((f) => (
            <button key={f.id} className={item} role="menuitem" disabled={folderId === f.id} onClick={() => { setOpen(false); onMove(f.id); }}>
              {folderId === f.id ? <Check className="h-4 w-4" /> : <FolderIcon className="h-4 w-4 text-zinc-400" />} <span className="truncate">{f.name}</span>
            </button>
          ))}
          <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />
          <button className={`${item} text-red-600`} role="menuitem" onClick={() => { setOpen(false); onDelete(); }}><Trash2 className="h-4 w-4" /> Delete</button>
        </div>
      )}
    </div>
  );
}

/** A small slide-shaped preview: the first slide's question and the mix of slide types. */
function DeckThumb({ deck }: { deck: PresentationSummary }) {
  const first = deck.firstSlide;
  const Icon = first ? SLIDE_ICONS[first.type] : LayoutGrid;
  const kinds = [...new Set(deck.types)].slice(0, 5);
  return (
    <div className="mb-4 flex aspect-video flex-col justify-between overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <div>
        <p className="eyebrow mb-1.5 flex items-center gap-1"><Icon className="h-3 w-3" />{first ? SLIDE_LABELS[first.type] : 'Empty'}</p>
        <p className="line-clamp-2 text-[15px] font-medium leading-snug text-zinc-800 dark:text-zinc-200">{first?.question || deck.title}</p>
      </div>
      <div className="flex items-center gap-1.5 text-zinc-400">
        {kinds.map((k) => {
          const K = SLIDE_ICONS[k];
          return <K key={k} className="h-3.5 w-3.5" aria-label={SLIDE_LABELS[k]} />;
        })}
        <span className="num ml-auto text-xs">{deck.slideCount}</span>
      </div>
    </div>
  );
}
