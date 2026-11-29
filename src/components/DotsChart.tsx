import { OPTION_COLORS, letter } from '../lib/colors';

/** One dot per vote, a column per option. Readable from the back of a room for small classes. */
export default function DotsChart({ options, counts, correct, size = 'md' }: { options: string[]; counts: number[]; correct?: number; size?: 'md' | 'xl' }) {
  const xl = size === 'xl';
  const total = counts.reduce((a, b) => a + b, 0);
  const dot = xl ? 22 : 12;
  const max = Math.max(1, ...counts);
  const perCol = Math.ceil(Math.sqrt(max * 1.6)); // keep columns roughly square-ish
  return (
    <div className={`grid items-end gap-4 ${xl ? 'min-h-[50vh]' : ''}`} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((opt, i) => {
        const n = counts[i] ?? 0;
        const faded = correct !== undefined && correct !== i;
        return (
          <div key={i} className={`flex flex-col items-center gap-3 transition-opacity ${faded ? 'opacity-40' : ''}`}>
            <div className="flex flex-wrap-reverse content-start justify-center gap-1" style={{ width: perCol * (dot + 4) }}>
              {Array.from({ length: n }, (_, k) => (
                <span key={k} className="animate-pop rounded-full" style={{ width: dot, height: dot, background: OPTION_COLORS[i % 8], animationDelay: `${k * 25}ms` }} />
              ))}
            </div>
            <div className="text-center">
              <div className={`num font-semibold ${xl ? 'text-3xl' : 'text-base'}`}>
                {n} <span className={`font-normal text-zinc-500 ${xl ? 'text-xl' : 'text-xs'}`}>{total ? Math.round((100 * n) / total) : 0}%</span>
              </div>
              <div className={`mt-1 flex items-center justify-center gap-1.5 font-medium ${xl ? 'text-xl' : 'text-xs'}`}>
                <span className={`num grid shrink-0 place-items-center rounded font-semibold text-white ${xl ? 'h-7 w-7 text-sm' : 'h-4 w-4 text-[9px]'}`} style={{ background: OPTION_COLORS[i % 8] }}>
                  {letter(i)}
                </span>
                <span className="line-clamp-2">{opt}</span>
                {correct === i && <span className="font-semibold text-emerald-600">· correct</span>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
