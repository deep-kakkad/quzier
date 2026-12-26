import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { api } from '../lib/api';
import { Fact, Switch } from './ui';
import type { PublicSettings } from '../../shared/public';

/** Turns a deck into a quiz anyone can play alone from a link. */
export default function PublicPanel({ presentationId }: { presentationId: string }) {
  const [s, setS] = useState<PublicSettings | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    api<PublicSettings>(`/presentations/${presentationId}/public`).then(setS).catch((e) => setError(e.message));
  }, [presentationId]);
  if (!s) return <p className="p-4 text-[14px] text-ink-3">{error || 'Loading…'}</p>;
  const link = `${location.origin}/q/${s.publicId}`;
  const flip = async (on: boolean) => {
    setError('');
    try {
      setS(await api<PublicSettings>(`/presentations/${presentationId}/public`, { body: { on } }));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };
  const left = s.slides - s.playable;
  return (
    <div className="w-[21rem] max-w-[calc(100vw-40px)] p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="t-headline">Public quiz</p>
          <p className="t-footnote mt-1">{s.on ? 'Anyone with the link can play, any time.' : 'Let anyone play this alone, any time, from a link.'}</p>
        </div>
        <Switch checked={s.on} onChange={flip} label="Public quiz" />
      </div>
      {error && <p className="mt-3 text-[14px] font-medium text-bad" role="alert">{error}</p>}
      {s.on && (
        <>
          <div className="mt-4 flex gap-2">
            <button className={`flex-1 ${copied ? 'btn-done animate-done' : 'btn-secondary'}`} onClick={copy}>
              {copied ? <><Check className="h-4 w-4" strokeWidth={2.75} /> Link copied</> : <><Copy className="h-4 w-4" /> Copy quiz link</>}
            </button>
            <a className="btn-secondary" href={link} target="_blank" rel="noreferrer">Open <ArrowUpRight className="h-4 w-4" /></a>
          </div>
          <div className="mt-4 flex gap-8">
            <Fact label="Finished it">{s.players}</Fact>
            {s.average !== null && <Fact label="Right on average">{s.average}%</Fact>}
          </div>
          <p className="t-footnote mt-3">First goes only. Your own test plays aren’t counted. Edits show up straight away.</p>
        </>
      )}
      <p className="t-footnote mt-3">
        {s.playable === 1 ? '1 question' : `${s.playable} questions`} will be in it.{left > 0 && ` ${left} ${left === 1 ? 'slide is' : 'slides are'} left out: only finished questions with a right answer work without you.`}
      </p>
    </div>
  );
}
