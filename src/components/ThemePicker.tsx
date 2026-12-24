import { useEffect, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { THEMES, themeMeta, type ThemeMeta } from '../lib/themes';
import type { ThemeId } from '../../shared/types';

/** A tiny slide drawn with the theme's own colours. */
export function ThemeSwatch({ theme, className = '' }: { theme: ThemeMeta; className?: string }) {
  const p = theme.preview;
  return (
    <span className={`relative block overflow-hidden rounded-xl ${className}`} style={{ background: p.bg }} aria-hidden>
      <span className="absolute inset-x-[12%] top-[16%] h-[11%] rounded-[2px]" style={{ background: p.ink, opacity: 0.9, width: '52%', fontFamily: p.serif ? 'serif' : undefined }} />
      <span className="absolute inset-x-[12%] top-[34%] h-[6%] rounded-[2px]" style={{ background: p.ink, opacity: 0.35, width: '34%' }} />
      <span className="absolute inset-x-[12%] bottom-[14%] flex gap-[6%]">
        {p.options.map((c, i) => (
          <span key={i} className="flex h-[14px] flex-1 items-center gap-[4px] rounded-[3px] px-[4px]" style={{ background: theme.dark ? 'rgb(255 255 255 / 0.1)' : p.surface, boxShadow: theme.dark ? undefined : '0 0 0 1px rgb(0 0 0 / 0.05)' }}>
            <span className="h-[7px] w-[7px] rounded-[2px]" style={{ background: c }} />
          </span>
        ))}
      </span>
    </span>
  );
}

export default function ThemePicker({ value, onChange }: { value: ThemeId; onChange: (t: ThemeId) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const current = themeMeta(value);
  return (
    <div className="relative" ref={ref}>
      <button className="btn-secondary max-sm:w-12 max-sm:px-0" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="listbox" aria-label={`Slide theme: ${current.name}`}>
        <Palette className="h-4 w-4" /> <span className="hidden sm:inline">{current.name}</span>
      </button>
      {open && (
        <div role="listbox" aria-label="Slide theme" className="animate-pop absolute right-0 top-full z-30 mt-2 w-[32rem] rounded-3xl bg-surface p-3 shadow-pop max-sm:fixed max-sm:inset-x-4 max-sm:top-20 max-sm:mt-0 max-sm:max-h-[calc(100dvh-96px)] max-sm:w-auto max-sm:overflow-y-auto">
          <p className="eyebrow px-2.5 pt-2 pb-2">Slide theme</p>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {THEMES.map((t) => {
              const on = t.id === value;
              return (
                <button
                  key={t.id}
                  role="option"
                  aria-selected={on}
                  onClick={() => {
                    onChange(t.id);
                    setOpen(false);
                  }}
                  className={`flex items-center gap-3 rounded-2xl p-2 text-left transition-[background-color,box-shadow] ${on ? 'bg-surface-2 shadow-[inset_0_0_0_2px_var(--cp-ink)]' : 'hover:bg-surface-2'}`}
                >
                  <ThemeSwatch theme={t} className="h-14 w-24 shrink-0 shadow-card" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-[14px] font-medium">
                      {t.name}
                      {on && <span className="grid h-5 w-5 place-items-center rounded-full bg-accent text-on-accent"><Check className="h-3 w-3" strokeWidth={3} /></span>}
                    </span>
                    <span className="block text-[12px] leading-snug text-ink-2">{t.blurb}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
