import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUp } from 'lucide-react';
import { api } from '../lib/api';
import ResultView from '../components/ResultView';
import GiveCertificates from '../components/GiveCertificates';
import { Fact, LiveDot } from '../components/ui';
import { SLIDE_ICONS } from '../lib/slideIcons';
import { SLIDE_LABELS, type SessionResults } from '../../shared/types';

export default function Results() {
  const { sessionId } = useParams();
  const [data, setData] = useState<SessionResults | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<SessionResults>(`/sessions/${sessionId}/results`).then(setData).catch((e) => setError(e.message));
  }, [sessionId]);

  if (error) return <div className="grid h-full place-items-center">{error}</div>;
  if (!data) return <div className="grid h-full place-items-center text-ink-3">Loading…</div>;

  const bySlide = new Map(data.slides.map((s) => [s.id, s]));
  const quizQs = data.questions.filter((q) => q.correctPct !== null);
  const asked = quizQs.filter((q) => q.responses > 0).length;
  const buzzers = data.slides.filter((s) => s.type === 'buzz').length;
  const avgCorrect = quizQs.length ? Math.round(quizQs.reduce((a, q) => a + (q.correctPct ?? 0), 0) / quizQs.length) : null;

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 bg-canvas/80 backdrop-blur-xl">
        <div className="mx-auto flex h-20 max-w-4xl items-center gap-4 px-6">
          <Link to="/" className="btn-secondary btn-icon" aria-label="Back to dashboard"><ArrowLeft className="h-4 w-4" /></Link>
          <div className="min-w-0">
            <h1 className="t-headline flex items-center gap-2 truncate">
              {!data.endedAt && <LiveDot />}
              {data.title}
            </h1>
            <p className="t-footnote num truncate">
              {new Date(data.startedAt).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })}
              {!data.endedAt && ' · still live'}
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-12 px-6 pt-6 pb-24">
        <div className="animate-fade-up flex flex-wrap items-baseline gap-x-12 gap-y-4">
          <Stat label={data.students.length === 1 ? 'student' : 'students'} value={String(data.students.length)} />
          <Stat label={data.questions.length === 1 ? 'question' : 'questions'} value={String(data.questions.length)} />
          {avgCorrect !== null && <Stat label="right on average" value={`${avgCorrect}%`} />}
          {data.qa.length > 0 && <Stat label="asked in Q&A" value={String(data.qa.length)} />}
        </div>

        <section>
          <h2 className="t-title2 mb-5">Questions</h2>
          <div className="space-y-4">
            {data.questions.map((q, i) => {
              const s = bySlide.get(q.slideId)!;
              const Icon = SLIDE_ICONS[s.type];
              return (
                <div key={q.slideId} className="card animate-fade-up p-6" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
                  <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="eyebrow flex items-center gap-1.5"><Icon className="h-3 w-3" /> {i + 1} · {SLIDE_LABELS[s.type]}</p>
                      <h3 className="t-headline mt-1.5">{s.question}</h3>
                    </div>
                    <div className="flex gap-7">
                      {q.correctPct !== null && <Fact label="Right">{q.correctPct}%</Fact>}
                      <Fact label={s.type === 'buzz' ? 'Buzzed' : 'Answers'}>{q.responses}</Fact>
                      {q.avgMs !== null && <Fact label="Average time">{(q.avgMs / 1000).toFixed(1)} s</Fact>}
                    </div>
                  </div>
                  <ResultView slide={s} result={q.result} sketchUrl={(pid) => `/api/sessions/${data.id}/sketch/${s.id}/${pid}`} />
                </div>
              );
            })}
          </div>
        </section>

        {data.qa.length > 0 && (
          <section>
            <h2 className="t-title2 mb-5">Questions from students</h2>
            <ul className="card p-2">
              {data.qa.map((q, i) => (
                <li key={i} className="flex items-start gap-4 px-5 py-4">
                  <span className="num flex w-12 shrink-0 items-center justify-center gap-1 rounded-full bg-surface-2 py-1.5 text-[13px] font-semibold"><ArrowUp className="h-3 w-3" />{q.votes}</span>
                  <span className="flex-1 text-[15px] leading-snug">
                    {q.text}
                    <span className="t-footnote mt-1 block">{q.author}{q.answered && ' · answered'}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {data.students.length > 0 && (
          <section>
            <h2 className="t-title2 mb-5">Students</h2>
            <div className="card overflow-x-auto p-3">
              <table className="w-full text-[15px]">
                <thead className="text-left">
                  <tr className="eyebrow [&>th]:bg-surface-2 [&>th:first-child]:rounded-l-2xl [&>th:last-child]:rounded-r-2xl">
                    <th className="px-5 py-3 font-semibold">Rank</th>
                    <th className="px-5 py-3 font-semibold">Nickname</th>
                    <th className="px-5 py-3 text-right font-semibold">Score</th>
                    {quizQs.length > 0 && <th className="px-5 py-3 text-right font-semibold">Correct</th>}
                    {buzzers > 0 && <th className="px-5 py-3 text-right font-semibold">Buzzers won</th>}
                    <th className="px-5 py-3 text-right font-semibold">Answered</th>
                  </tr>
                </thead>
                <tbody>
                  {data.students.map((st) => (
                    <tr key={st.id}>
                      <td className="num px-5 py-3 text-ink-3">{st.rank}</td>
                      <td className="px-5 py-3 font-medium">{st.nickname}</td>
                      <td className="num px-5 py-3 text-right font-medium">{st.score.toLocaleString()}</td>
                      {quizQs.length > 0 && <td className="num px-5 py-3 text-right text-ink-2">{st.correct} / {quizQs.length}</td>}
                      {buzzers > 0 && <td className="num px-5 py-3 text-right text-ink-2">{st.buzzWins} / {buzzers}</td>}
                      <td className="num px-5 py-3 text-right text-ink-2">{st.answered} / {data.questions.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {data.endedAt && data.students.length > 0 && asked > 0 && <GiveCertificates data={data} total={asked} />}
      </main>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex items-baseline gap-2.5">
      <span className="figure text-[64px]">{value}</span>
      <span className="text-[17px] text-ink-2">{label}</span>
    </p>
  );
}
