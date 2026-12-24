import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { api } from '../lib/api';
import QR from './QR';
import { Fact } from './ui';
import type { ShareInfo } from '../../shared/types';

const fmtCode = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`;

function validity(expiresAt: string): string {
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return 'expired';
  const h = Math.round(ms / 3600_000);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} days`;
}

/** Join code, link and QR for a deck. The code stays the same between lessons while it is valid. */
export default function SharePanel({ presentationId }: { presentationId: string }) {
  const [info, setInfo] = useState<ShareInfo | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kept, setKept] = useState(0);
  useEffect(() => {
    api<ShareInfo>(`/presentations/${presentationId}/share`).then(setInfo);
  }, [presentationId]);
  if (!info) return <p className="p-6 text-ink-3">Loading…</p>;
  const link = `${location.origin}/join/${info.code}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };
  const extend = async (days: 2 | 7 | 14) => {
    setBusy(true);
    setInfo(await api<ShareInfo>(`/presentations/${presentationId}/share`, { body: { extendDays: days } }));
    setBusy(false);
    setKept(days);
    setTimeout(() => setKept(0), 1800);
  };
  return (
    <div className="w-[21rem] max-w-[calc(100vw-40px)] p-4">
      <p className="eyebrow mb-3">Students join with</p>
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="figure text-[44px]">{fmtCode(info.code)}</p>
          <p className="t-footnote mt-2 truncate">at {location.host}/join</p>
        </div>
        <div className="rounded-2xl bg-white p-1.5"><QR text={link} className="h-20 w-20" /></div>
      </div>
      <button key={copied ? 'done' : 'copy'} className={`mt-5 w-full ${copied ? 'btn-done animate-done' : 'btn-primary'}`} onClick={copy}>
        {copied ? <><Check className="h-4 w-4" strokeWidth={2.75} /> Link copied</> : <><Copy className="h-4 w-4" /> Copy join link</>}
      </button>
      <div className="mt-5 flex items-end justify-between gap-3">
        <Fact label="Valid for">{validity(info.expiresAt)}</Fact>
        <div className="flex gap-1.5">
          {([2, 7, 14] as const).map((d) => (
            <button key={d} className={kept === d ? 'btn-done btn-sm animate-done' : 'btn-ghost btn-sm'} disabled={busy} onClick={() => extend(d)} title={`Keep this code for ${d} days`}>
              {kept === d && <Check className="h-3.5 w-3.5" strokeWidth={2.75} />}{d} days
            </button>
          ))}
        </div>
      </div>
      <p className="t-footnote mt-3">Each lesson renews it for 48 hours. The link and QR never change.</p>
    </div>
  );
}
