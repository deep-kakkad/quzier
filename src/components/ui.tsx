// Small, opinionated UI primitives shared by every screen.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

// ---------- Segmented control ----------
export function Segmented<T extends string | number>({
  value, onChange, options, label, size = 'md', className = '',
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
  label: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={`inline-flex w-full rounded-[10px] bg-surface-2 p-[3px] ${className}`}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`flex-1 rounded-[8px] font-medium transition-[background-color,box-shadow,color] duration-200 ${size === 'sm' ? 'h-7 text-[12px]' : 'h-8 text-[13px]'} ${
              on ? 'bg-surface text-ink shadow-card' : 'text-ink-2 hover:text-ink'
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// ---------- Switch ----------
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-[28px] w-[48px] shrink-0 rounded-full transition-colors duration-200 ${checked ? 'bg-good' : 'bg-surface-3'}`}
    >
      <span
        className="absolute top-[3px] h-[22px] w-[22px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/.25)] transition-[left] duration-200 ease-[var(--ease-out-quint)]"
        style={{ left: checked ? 23 : 3 }}
      />
    </button>
  );
}

// ---------- Field ----------
export function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <p className="mt-1.5 text-[12px] leading-snug text-ink-3">{hint}</p>}
    </div>
  );
}

// ---------- Dialogs (replace window.prompt / confirm) ----------
interface Ask {
  title: string;
  message?: string;
  confirmLabel?: string;
  destructive?: boolean;
  input?: { placeholder?: string; defaultValue?: string; maxLength?: number };
}
type Resolve = (v: string | boolean | null) => void;
const DialogCtx = createContext<(a: Ask) => Promise<string | boolean | null>>(() => Promise.resolve(null));

export function useDialog() {
  const ask = useContext(DialogCtx);
  return {
    confirm: (a: Omit<Ask, 'input'>) => ask(a).then((v) => v === true),
    prompt: (a: Omit<Ask, 'destructive'> & { input: NonNullable<Ask['input']> }) => ask(a).then((v) => (typeof v === 'string' ? v : null)),
  };
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<{ ask: Ask; resolve: Resolve } | null>(null);
  const ask = useCallback((a: Ask) => new Promise<string | boolean | null>((resolve) => setCurrent({ ask: a, resolve })), []);
  const close = (v: string | boolean | null) => {
    current?.resolve(v);
    setCurrent(null);
  };
  return (
    <DialogCtx.Provider value={ask}>
      {children}
      {current && <DialogView ask={current.ask} onClose={close} />}
    </DialogCtx.Provider>
  );
}

function DialogView({ ask, onClose }: { ask: Ask; onClose: (v: string | boolean | null) => void }) {
  const [value, setValue] = useState(ask.input?.defaultValue ?? '');
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelValue = ask.input ? null : false;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose(cancelValue);
    window.addEventListener('keydown', onKey);
    inputRef.current?.select();
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ask.input) {
      const v = value.trim();
      if (v) onClose(v);
    } else onClose(true);
  };
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-black/30 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose(cancelValue)}>
      <form onSubmit={submit} role="dialog" aria-modal aria-labelledby="dlg-title" className="animate-sheet w-full max-w-sm rounded-2xl bg-surface p-6 shadow-pop">
        <h2 id="dlg-title" className="t-title2">{ask.title}</h2>
        {ask.message && <p className="t-body mt-2 text-ink-2">{ask.message}</p>}
        {ask.input && (
          <input
            ref={inputRef}
            className="input mt-5"
            autoFocus
            maxLength={ask.input.maxLength ?? 60}
            placeholder={ask.input.placeholder}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        )}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => onClose(cancelValue)}>Cancel</button>
          <button type="submit" className={ask.destructive ? 'btn bg-bad text-white hover:opacity-90' : 'btn-primary'} disabled={!!ask.input && !value.trim()}>
            {ask.confirmLabel ?? (ask.input ? 'Save' : 'Confirm')}
          </button>
        </div>
      </form>
    </div>
  );
}

// ---------- Menu (popover) ----------
/** Rendered in a portal with fixed positioning, so a card's overflow or a sticky header can never clip or cover it. */
export function Menu({ button, children, align = 'right', up = false }: { button: ReactNode; children: ReactNode; align?: 'left' | 'right'; up?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left?: number; right?: number }>({});
  const ref = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const place = useCallback(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const h = panel.current?.offsetHeight ?? 240;
    const openUp = up || (r.bottom + 8 + h > window.innerHeight && r.top > h + 8);
    setPos({
      ...(openUp ? { bottom: window.innerHeight - r.top + 8 } : { top: r.bottom + 8 }),
      ...(align === 'right' ? { right: window.innerWidth - r.right } : { left: r.left }),
    });
  }, [align, up]);
  useEffect(() => {
    if (!open) return;
    place();
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && !panel.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const away = () => setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', away);
    window.addEventListener('scroll', away, true);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', away);
      window.removeEventListener('scroll', away, true);
    };
  }, [open, place]);
  return (
    <div className="relative" ref={ref}>
      <div onClick={() => setOpen((o) => !o)}>{button}</div>
      {open &&
        createPortal(
          <div ref={panel} role="menu" onClick={() => setOpen(false)} className="animate-pop fixed z-50 min-w-52 rounded-xl bg-surface p-1.5 shadow-pop" style={pos}>
            {children}
          </div>,
          document.body,
        )}
    </div>
  );
}
export const menuItem = 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[14px] text-ink hover:bg-surface-2 disabled:opacity-50 disabled:hover:bg-transparent';

// ---------- Empty state ----------
export function EmptyState({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="animate-fade-up flex flex-col items-center px-6 py-20 text-center">
      <div className="relative mb-7 h-16 w-24" aria-hidden>
        <div className="absolute inset-x-6 top-0 h-12 rounded-lg bg-surface-3" />
        <div className="absolute inset-x-3 top-2 h-12 rounded-lg bg-surface-2 shadow-card" />
        <div className="absolute inset-x-0 top-4 h-12 rounded-lg bg-surface shadow-float" />
      </div>
      <h2 className="t-title2">{title}</h2>
      {text && <p className="t-body mt-2 max-w-sm text-ink-2">{text}</p>}
      {children && <div className="mt-6 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

// ---------- Live dot ----------
export function LiveDot({ className = '' }: { className?: string }) {
  return (
    <span className={`relative inline-flex h-2 w-2 ${className}`} aria-hidden>
      <span className="absolute inset-0 rounded-full bg-good" style={{ animation: 'pulse-dot 1.6s ease-in-out infinite' }} />
      <span className="relative h-2 w-2 rounded-full bg-good" />
    </span>
  );
}
