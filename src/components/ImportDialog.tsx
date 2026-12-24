import { useEffect, useState } from 'react';
import { Sparkles, WandSparkles } from 'lucide-react';
import type { Slide } from '../../shared/types';
import { SLIDE_LABELS, correctSet } from '../../shared/types';
import { api } from '../lib/api';

const EXAMPLE = `Fractions review

1. What is 1/2 + 1/4?
A) 2/6
B) 3/4
C) 1/8
Answer: B

2. 3/4 is greater than 2/3.
True / False
Answer: True

3. Write 0.5 as a fraction.
Answer: 1/2`;

export type Imported = { title: string; slides: Slide[]; ai: boolean };

/** Paste questions, options and answers; the server turns them into slides (with Claude when a key is configured). */
export default function ImportDialog({ onDone, onClose, mode }: { onDone: (r: Imported) => void | Promise<void>; onClose: () => void; mode: 'create' | 'append' }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ai, setAi] = useState<boolean | null>(null);
  const [preview, setPreview] = useState<Imported | null>(null);

  useEffect(() => {
    api<{ ai: boolean }>('/import/status').then((s) => setAi(s.ai)).catch(() => setAi(false));
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function read() {
    setBusy(true);
    setError('');
    try {
      setPreview(await api<Imported>('/import', { body: { text } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    if (!preview) return;
    setBusy(true);
    try {
      await onDone(preview);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] grid grid-cols-[minmax(0,1fr)] place-items-center bg-black/30 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="dialog" aria-modal aria-labelledby="imp-title" className="animate-sheet flex w-full max-w-2xl flex-col rounded-3xl bg-surface p-7 shadow-pop" style={{ maxHeight: 'min(44rem, calc(100dvh - 2rem))' }}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="imp-title" className="t-title2 flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-full bg-accent text-on-accent"><WandSparkles className="h-5 w-5" /></span> Paste a quiz</h2>
            <p className="t-body mt-1.5 text-ink-2">
              Paste questions with their options and answers in any layout. {ai === false ? 'The built-in reader handles numbered questions, lettered options and “Answer:” lines.' : 'Claude reads them and builds the slides.'}
            </p>
          </div>
          {ai && <span className="chip shrink-0 bg-accent text-on-accent"><Sparkles className="h-3 w-3" /> AI</span>}
        </div>

        {!preview ? (
          <>
            <textarea
              className="input mt-4 min-h-[16rem] flex-1 resize-y font-mono text-[13px] leading-relaxed"
              placeholder={EXAMPLE}
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoFocus
              aria-label="Quiz text"
              disabled={busy}
            />
            <div className="mt-2 flex items-center justify-between gap-3">
              <button type="button" className="btn-ghost btn-sm" onClick={() => setText(EXAMPLE)} disabled={busy}>Try the example</button>
              <span className="text-[12px] text-ink-3">{text.length.toLocaleString()} / 60,000</span>
            </div>
          </>
        ) : (
          <div className="mt-4 min-h-0 flex-1 overflow-y-auto rounded-2xl bg-surface-2 p-3">
            <p className="eyebrow px-1 pb-2">{preview.slides.length} slide{preview.slides.length === 1 ? '' : 's'}{mode === 'create' ? ` · “${preview.title}”` : ''}</p>
            <ol className="space-y-1">
              {preview.slides.map((s, i) => (
                <li key={s.id} className="flex items-start gap-3 rounded-2xl bg-surface px-4 py-3">
                  <span className="mt-0.5 w-5 shrink-0 text-right text-[13px] tabular-nums text-ink-3">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{s.question || '(untitled)'}</span>
                    <span className="block truncate text-[13px] text-ink-2">
                      {SLIDE_LABELS[s.type]}
                      {s.type === 'quiz' || s.type === 'tf' ? ` · answer: ${correctSet(s).map((i) => s.options[i]).join(' + ')}` : ''}
                      {s.type === 'type' ? ` · accepts: ${s.accepted?.join(', ')}` : ''}
                      {s.type === 'mcq' ? ` · ${s.options.length} options, no correct answer` : ''}
                      {s.type === 'rank' && s.graded ? ' · graded, in the listed order' : ''}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {error && <p className="mt-3 text-[13px] text-bad" role="alert">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          {preview ? (
            <>
              <button type="button" className="btn-ghost" onClick={() => setPreview(null)} disabled={busy}>Back</button>
              <button type="button" className="btn-primary" onClick={finish} disabled={busy}>
                {busy ? 'Saving…' : mode === 'create' ? 'Create presentation' : `Add ${preview.slides.length} slide${preview.slides.length === 1 ? '' : 's'}`}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
              <button type="button" className="btn-primary" onClick={read} disabled={busy || !text.trim()}>
                {busy ? 'Reading…' : 'Build slides'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
