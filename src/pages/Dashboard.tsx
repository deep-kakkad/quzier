import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, Copy, Folder as FolderIcon, FolderInput, LayoutGrid, Link2, LogOut, MoreHorizontal, Pencil, Play, Plus, Trash2, WandSparkles } from 'lucide-react';
import { api } from '../lib/api';
import { timeAgo } from '../lib/hooks';
import Logo from '../components/Logo';
import { EmptyState, Fact, LiveDot, Menu, menuItem, useDialog } from '../components/ui';
import ImportDialog from '../components/ImportDialog';
import { SLIDE_ICONS } from '../lib/slideIcons';
import { themeMeta } from '../lib/themes';
import { SLIDE_LABELS, newSlide, type Folder, type PresentationSummary, type SessionSummary, type ShareInfo, type Slide } from '../../shared/types';

const uid = () => crypto.randomUUID();
const FOLDER_KEY = 'classpulse:folder';

function sampleSlides(): Slide[] {
  return [
    { ...newSlide('heading', uid()), question: 'Welcome to DeepMeter', body: 'Join on your phone with the code on screen.' },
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
  const [current, setCurrent] = useState<string>(readFolder);
  const [busy, setBusy] = useState<string | null>(null);
  const nav = useNavigate();
  const dialog = useDialog();
  const [importing, setImporting] = useState(false);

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
  const currentFolder = folders.find((f) => f.id === current);
  const count = (id: string | null) => (items ?? []).filter((p) => id === null || p.folderId === id).length;

  async function create(sample = false) {
    setBusy('new');
    const body = sample
      ? { title: 'Sample: Fractions review', slides: sampleSlides(), folderId }
      : { title: 'Untitled presentation', slides: [newSlide('mcq', uid())], folderId };
    const { id } = await api<{ id: string }>('/presentations', { body });
    nav(`/edit/${id}`);
  }

  async function createFromImport(r: { title: string; slides: Slide[] }) {
    const { id } = await api<{ id: string }>('/presentations', { body: { title: r.title, slides: r.slides, folderId } });
    nav(`/edit/${id}`);
  }

  async function present(id: string) {
    setBusy(id);
    try {
      const { sessionId } = await api<{ sessionId: string }>(`/presentations/${id}/sessions`, { body: {} });
      nav(`/present/${sessionId}`);
    } catch (e) {
      setBusy(null);
      await dialog.confirm({ title: 'Could not start', message: (e as Error).message, confirmLabel: 'OK' });
    }
  }

  async function copyLink(p: PresentationSummary) {
    const info = await api<ShareInfo>(`/presentations/${p.id}/share`);
    const link = `${location.origin}/join/${info.code}`;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      await dialog.confirm({ title: 'Join link', message: link, confirmLabel: 'OK' });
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
    if (!(await dialog.confirm({ title: `Delete “${p.title}”?`, message: 'Results from past sessions are kept.', confirmLabel: 'Delete', destructive: true }))) return;
    await api(`/presentations/${p.id}`, { method: 'DELETE' });
    load();
  }
  async function newFolder() {
    const name = await dialog.prompt({ title: 'New folder', input: { placeholder: 'e.g. Maths 9B' }, confirmLabel: 'Create' });
    if (!name) return;
    const f = await api<Folder>('/folders', { body: { name } });
    setCurrent(f.id);
    load();
  }
  async function renameFolder(f: Folder) {
    const name = await dialog.prompt({ title: 'Rename folder', input: { defaultValue: f.name }, confirmLabel: 'Rename' });
    if (!name || name === f.name) return;
    await api(`/folders/${f.id}`, { method: 'PATCH', body: { name } });
    load();
  }
  async function deleteFolder(f: Folder) {
    if (!(await dialog.confirm({ title: `Delete “${f.name}”?`, message: 'The presentations inside are kept and move to All presentations.', confirmLabel: 'Delete folder', destructive: true }))) return;
    await api(`/folders/${f.id}`, { method: 'DELETE' });
    setCurrent('all');
    load();
  }
  async function removeSession(s: SessionSummary) {
    if (!(await dialog.confirm({ title: 'Delete these results?', message: `${s.title} · ${new Date(s.startedAt).toLocaleString()}`, confirmLabel: 'Delete', destructive: true }))) return;
    await api(`/sessions/${s.id}`, { method: 'DELETE' });
    load();
  }
  async function logout() {
    await api('/logout', { body: {} });
    nav('/login');
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 bg-canvas/80 backdrop-blur-xl">
        <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-6">
          <Logo className="text-[17px]" />
          <div className="flex items-center gap-2">
            <button className="btn-primary" onClick={() => create()} disabled={busy === 'new'}>
              <Plus className="h-4 w-4" strokeWidth={2.5} /> <span>New<span className="hidden sm:inline"> presentation</span></span>
            </button>
            <button className="btn-secondary" onClick={() => setImporting(true)} title="Paste questions, options and answers">
              <WandSparkles className="h-4 w-4" /> <span className="hidden sm:inline">Paste a quiz</span>
            </button>
            <button className="btn-secondary btn-icon" onClick={logout} aria-label="Log out" title="Log out"><LogOut className="h-4 w-4" /></button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 pt-4 pb-20">
        <div className="flex flex-col gap-8 md:flex-row md:gap-8">
          <nav aria-label="Library" className="md:w-52 md:shrink-0">
            <p className="eyebrow mb-2 hidden px-3 md:block">Library</p>
            <div className="flex gap-1 overflow-x-auto md:flex-col">
              <FolderButton active={current === 'all'} onClick={() => setCurrent('all')} label="All presentations" n={count(null)} icon={<LayoutGrid className="h-4 w-4" />} />
              {folders.map((f) => (
                <FolderButton key={f.id} active={current === f.id} onClick={() => setCurrent(f.id)} label={f.name} n={count(f.id)} icon={<FolderIcon className="h-4 w-4" />} />
              ))}
              <button className="flex h-11 shrink-0 items-center gap-2.5 rounded-full px-4 text-[15px] font-semibold text-ink-2 transition-colors hover:bg-ink/[0.06] hover:text-ink" onClick={newFolder}>
                <Plus className="h-4 w-4" /> New folder
              </button>
            </div>
          </nav>

          <section className="min-w-0 flex-1">
            <div className="mb-6 flex items-end justify-between gap-4">
              <h1 className="t-title">{currentFolder ? currentFolder.name : 'All presentations'}</h1>
              {currentFolder && (
                <div className="flex gap-2">
                  <button className="icon-btn" onClick={() => renameFolder(currentFolder)} aria-label="Rename folder" title="Rename folder"><Pencil className="h-4 w-4" /></button>
                  <button className="icon-btn hover:bg-bad-soft hover:text-bad" onClick={() => deleteFolder(currentFolder)} aria-label="Delete folder" title="Delete folder"><Trash2 className="h-4 w-4" /></button>
                </div>
              )}
            </div>

            {items === null ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy>
                {[0, 1, 2].map((i) => <div key={i} className="aspect-[4/3] animate-pulse rounded-3xl bg-surface-3/50" />)}
              </div>
            ) : visible.length === 0 ? (
              <EmptyState
                title={currentFolder ? 'Nothing here yet' : 'Your first presentation'}
                text="Build a deck of polls and quizzes, then press Present. Students join from their phones with a six-digit code."
              >
                <button className="btn-primary" onClick={() => create()}>Create presentation</button>
                <button className="btn-secondary" onClick={() => create(true)}>Start from a sample quiz</button>
                <button className="btn-secondary" onClick={() => setImporting(true)}><WandSparkles className="h-4 w-4" /> Paste a quiz</button>
              </EmptyState>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {visible.map((p, i) => (
                  <article
                    key={p.id}
                    className="group card animate-fade-up relative overflow-hidden hover:z-30 focus-within:z-30 transition-[transform,box-shadow] duration-300 ease-[var(--ease-out-quint)] hover:-translate-y-0.5 hover:shadow-float"
                    style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}
                  >
                    <Link to={`/edit/${p.id}`} className="block p-3 pb-0">
                      <DeckThumb deck={p} />
                      <div className="px-2 pt-4 pb-4">
                        <h2 className="t-headline truncate">{p.title}</h2>
                        <p className="t-footnote mt-0.5 truncate">
                          {p.slideCount} slide{p.slideCount === 1 ? '' : 's'} · {timeAgo(p.updatedAt)}
                          {p.sessionCount > 0 && ` · presented ${p.sessionCount}×`}
                          {p.isPublic && ' · public'}
                          {current === 'all' && p.folderId && ` · ${folders.find((f) => f.id === p.folderId)?.name ?? ''}`}
                        </p>
                      </div>
                    </Link>
                    <footer className="flex items-center gap-2 px-4 pb-4">
                      <button className="btn-primary h-10 px-4" onClick={() => present(p.id)} disabled={busy === p.id || p.slideCount === 0}>
                        <Play className="h-3.5 w-3.5 fill-current" /> Present
                      </button>
                      <Link to={`/edit/${p.id}`} className="icon-btn ml-auto" aria-label={`Edit ${p.title}`} title="Edit"><Pencil className="h-4 w-4" /></Link>
                      <div>
                        <Menu
                          up
                          button={<button className="icon-btn" aria-label={`More actions for ${p.title}`}><MoreHorizontal className="h-4 w-4" /></button>}
                        >
                          <button className={menuItem} role="menuitem" onClick={() => copyLink(p)}><Link2 className="h-4 w-4 text-ink-3" /> Copy join link</button>
                          <button className={menuItem} role="menuitem" onClick={() => duplicate(p)}><Copy className="h-4 w-4 text-ink-3" /> Duplicate</button>
                          <p className="eyebrow px-2.5 pt-2.5 pb-1">Move to</p>
                          <button className={menuItem} role="menuitem" disabled={p.folderId === null} onClick={() => move(p, null)}>
                            {p.folderId === null ? <Check className="h-4 w-4" /> : <FolderInput className="h-4 w-4 text-ink-3" />} No folder
                          </button>
                          {folders.map((f) => (
                            <button key={f.id} className={menuItem} role="menuitem" disabled={p.folderId === f.id} onClick={() => move(p, f.id)}>
                              {p.folderId === f.id ? <Check className="h-4 w-4" /> : <FolderIcon className="h-4 w-4 text-ink-3" />} <span className="truncate">{f.name}</span>
                            </button>
                          ))}
                          <div className="my-1 border-t hairline" />
                          <button className={`${menuItem} text-bad`} role="menuitem" onClick={() => remove(p)}><Trash2 className="h-4 w-4" /> Delete</button>
                        </Menu>
                      </div>
                    </footer>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        {sessions.length > 0 && (
          <section className="mt-14 md:ml-60">
            <h2 className="t-title2 mb-4">Past sessions</h2>
            <div className="card p-2">
              {sessions.map((s) => (
                <div key={s.id} className="flex items-center gap-3 rounded-2xl px-4 py-3 transition-colors hover:bg-surface-2">
                  <div className="min-w-0 flex-1">
                    <p className="t-headline flex items-center gap-2 truncate">
                      {!s.endedAt && <LiveDot />}
                      {s.title}
                    </p>
                    <p className="t-footnote num">
                      {new Date(s.startedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                      {!s.endedAt && ` · live, code ${s.code}`}
                    </p>
                  </div>
                  <span className="mr-3 hidden w-20 sm:block"><Fact label="Students">{s.participants}</Fact></span>
                  {!s.endedAt && <Link to={`/present/${s.id}`} className="btn-primary h-10 px-4">Resume</Link>}
                  <Link to={`/results/${s.id}`} className="btn-ghost h-10 px-4">Results</Link>
                  <button className="icon-btn hover:bg-bad-soft hover:text-bad" onClick={() => removeSession(s)} aria-label="Delete session"><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
      {importing && <ImportDialog mode="create" onClose={() => setImporting(false)} onDone={createFromImport} />}
    </div>
  );
}

function FolderButton({ active, onClick, label, n, icon }: { active: boolean; onClick: () => void; label: string; n: number; icon: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex h-11 shrink-0 items-center gap-2.5 rounded-full px-4 text-left text-[15px] transition-colors ${
        active ? 'bg-surface font-semibold text-ink' : 'font-medium text-ink-2 hover:bg-ink/[0.06] hover:text-ink'
      }`}
    >
      <span className={active ? 'text-ink' : 'text-ink-3'}>{icon}</span>
      <span className="max-w-40 flex-1 truncate">{label}</span>
      <span className="num text-[13px] text-ink-3">{n}</span>
    </button>
  );
}

/** The card's top: a miniature of the first slide, so a deck is recognisable at a glance. */
function DeckThumb({ deck }: { deck: PresentationSummary }) {
  const first = deck.firstSlide;
  const Icon = first ? SLIDE_ICONS[first.type] : LayoutGrid;
  const kinds = [...new Set(deck.types)].slice(0, 6);
  const t = themeMeta(deck.theme);
  return (
    <div className="relative aspect-[16/10] rounded-2xl p-4" style={{ background: t.preview.bg }}>
      <div className="flex h-full flex-col justify-between rounded-xl p-4 shadow-card transition-transform duration-300 group-hover:scale-[1.02]"
        style={{ background: t.dark ? 'rgb(255 255 255 / 0.08)' : t.preview.surface, color: t.preview.ink }}>
        <div>
          <p className="eyebrow mb-1.5 flex items-center gap-1.5 text-[12px]" style={{ color: t.preview.ink, opacity: 0.55 }}><Icon className="h-3 w-3" />{first ? SLIDE_LABELS[first.type] : 'Empty'}</p>
          <p className="line-clamp-2 text-[17px] font-semibold leading-[1.15] tracking-[-0.02em]" style={{ fontFamily: t.preview.serif ? '"Fraunces Variable", Georgia, serif' : undefined }}>{first?.question || deck.title}</p>
        </div>
        <div className="flex items-center gap-1.5" style={{ color: t.preview.ink, opacity: 0.45 }}>
          {kinds.map((k) => {
            const K = SLIDE_ICONS[k];
            return <K key={k} className="h-3.5 w-3.5" aria-label={SLIDE_LABELS[k]} />;
          })}
        </div>
      </div>
    </div>
  );
}
