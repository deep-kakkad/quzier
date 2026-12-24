import { Check } from 'lucide-react';
import { optionColor, letter } from '../lib/colors';

/** One dot per vote, a column per option. Readable from the back of a room for small classes. */
export default function DotsChart({ options, counts, correct, size = 'md' }: { options: string[]; counts: number[]; correct?: number[]; size?: 'md' | 'xl' }) {
  const xl = size === 'xl';
  const total = counts.reduce((a, b) => a + b, 0);
  const dot = xl ? 22 : 12;
  const max = Math.max(1, ...counts);
  const perCol = Math.ceil(Math.sqrt(max * 1.6));
  return (
    <div className={`grid items-end gap-6 ${xl ? 'min-h-[50vh]' : ''}`} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((opt, i) => {
        const n = counts[i] ?? 0;
        const faded = correct !== undefined && !correct.includes(i);
        return (
          <div key={i} className={`flex flex-col items-center gap-4 transition-opacity duration-500 ${faded ? 'opacity-40' : ''}`}>
            <div className="flex flex-wrap-reverse content-start justify-center gap-1" style={{ width: perCol * (dot + 4) }}>
              {Array.from({ length: n }, (_, k) => (
                <span key={k} className="animate-pop rounded-full" style={{ width: dot, height: dot, background: optionColor(i), animationDelay: `${k * 25}ms` }} />
              ))}
            </div>
            <div className="text-center">
              <div className={`figure ${xl ? 'text-[52px]' : 'text-[24px]'}`}>
                {total ? Math.round((100 * n) / total) : 0}%<span className={`ml-2 font-medium tracking-normal text-ink-2 ${xl ? 'text-xl' : 'text-[14px]'}`}>{n} {n === 1 ? 'vote' : 'votes'}</span>
              </div>
              <div className={`mt-1.5 flex items-center justify-center gap-2 font-medium ${xl ? 'text-[22px]' : 'text-[13px]'}`}>
                <span className={`num grid shrink-0 place-items-center rounded-md font-semibold text-on-opt ${xl ? 'h-8 w-8 text-base' : 'h-5 w-5 text-[10px]'}`} style={{ background: optionColor(i) }}>
                  {letter(i)}
                </span>
                <span className="line-clamp-2">{opt}</span>
                {correct?.includes(i) && <span className={`grid shrink-0 place-items-center rounded-full bg-good-fill text-on-good ${xl ? 'h-8 w-8' : 'h-5 w-5'}`}><Check className={xl ? 'h-5 w-5' : 'h-3.5 w-3.5'} strokeWidth={2.75} /></span>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
