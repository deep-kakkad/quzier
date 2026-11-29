import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { ArrowLeft } from 'lucide-react';
import ResultView from '../components/ResultView';
import { SLIDE_LABELS, type SessionResults } from '../../shared/types';

export default function Results() {
  const { sessionId } = useParams();
  const [data, setData] = useState<SessionResults | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<SessionResults>(`/sessions/${sessionId}/results`).then(setData).catch((e) => setError(e.message));
  }, [sessionId]);

  if (error) return <div className="grid h-full place-items-center">{error}</div>;
  if (!data) return <div className="grid h-full place-items-center text-zinc-400">Loading…</div>;

  const bySlide = new Map(data.slides.map((s) => [s.id, s]));
  const quizQs = data.questions.filter((q) => q.correctPct !== null);
  const avgCorrect = quizQs.length ? Math.round(quizQs.reduce((a, q) => a + (q.correctPct ?? 0), 0) / quizQs.length) : null;

  return (
    <div className="min-h-full">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 sm:px-6">
          <Link to="/" className="btn-ghost px-2.5" aria-label="Back to dashboard"><ArrowLeft className="h-4 w-4" /></Link>
          <div className="min-w-0">
            <h1 className="truncate font-semibold tracking-tight">{data.title}</h1>
            <p className="text-xs text-zinc-500">
              {new Date(data.startedAt).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })}
              {!data.endedAt && ' · still live'}
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Stat label="Students" value={String(data.students.length)} />
          <Stat label="Questions" value={String(data.questions.length)} />
          {avgCorrect !== null && <Stat label="Avg. quiz accuracy" value={`${avgCorrect}%`} />}
        </div>

        <section>
          <h2 className="mb-3 text-lg font-semibold tracking-tight">Questions</h2>
          <div className="space-y-4">
            {data.questions.map((q, i) => {
              const s = bySlide.get(q.slideId)!;
              return (
                <div key={q.slideId} className="card p-5">
                  <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="eyebrow">Q{i + 1} · {SLIDE_LABELS[s.type]}</p>
                      <h3 className="mt-0.5 font-semibold">{s.question}</h3>
                    </div>
                    <div className="flex gap-2 text-xs">
                      {q.correctPct !== null && (
                        <span className={`num rounded-md px-2 py-0.5 font-medium ${q.correctPct >= 70 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300' : q.correctPct >= 40 ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300' : 'bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300'}`}>
                          {q.correctPct}% correct
                        </span>
                      )}
                      <span className="num rounded-md bg-zinc-100 px-2 py-0.5 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{q.responses} answers</span>
                      {q.avgMs !== null && <span className="num rounded-md bg-zinc-100 px-2 py-0.5 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">avg {(q.avgMs / 1000).toFixed(1)}s</span>}
                    </div>
                  </div>
                  <ResultView slide={s} result={q.result} />
                </div>
              );
            })}
          </div>
        </section>

        {data.qa.length > 0 && (
          <section>
            <h2 className="mb-3 text-lg font-semibold tracking-tight">Questions from students</h2>
            <ul className="card divide-y divide-zinc-100 dark:divide-zinc-800">
              {data.qa.map((q, i) => (
                <li key={i} className="flex items-start gap-4 px-5 py-3 text-sm">
                  <span className="num w-12 shrink-0 rounded-md border border-zinc-200 py-0.5 text-center font-semibold dark:border-zinc-800">↑ {q.votes}</span>
                  <span className="flex-1">
                    {q.text}
                    <span className="mt-0.5 block text-xs text-zinc-500">
                      {q.author}
                      {q.answered && ' · answered'}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {data.students.length > 0 && (
          <section>
            <h2 className="mb-3 text-lg font-semibold tracking-tight">Students</h2>
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800">
                  <tr>
                    <th className="px-5 py-3">Rank</th>
                    <th className="px-5 py-3">Nickname</th>
                    <th className="px-5 py-3 text-right">Score</th>
                    {quizQs.length > 0 && <th className="px-5 py-3 text-right">Correct</th>}
                    <th className="px-5 py-3 text-right">Answered</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {data.students.map((st) => (
                    <tr key={st.id}>
                      <td className="px-5 py-2.5 font-semibold text-zinc-400 tabular-nums">{st.rank}</td>
                      <td className="px-5 py-2.5 font-medium">{st.nickname}</td>
                      <td className="px-5 py-2.5 text-right tabular-nums">{st.score.toLocaleString()}</td>
                      {quizQs.length > 0 && <td className="px-5 py-2.5 text-right tabular-nums">{st.correct} / {quizQs.length}</td>}
                      <td className="px-5 py-2.5 text-right tabular-nums">{st.answered} / {data.questions.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card p-4">
      <p className="eyebrow">{label}</p>
      <p className="num mt-1 text-2xl font-semibold">{value}</p>
    </div>
  );
}
