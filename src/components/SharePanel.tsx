import { useEffect, useState } from 'react';
import { Check, Copy, Link2 } from 'lucide-react';
import { api } from '../lib/api';
import QR from './QR';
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
  };
  return (
    <div className="w-80 p-4">
      <p className="eyebrow mb-3">Students join with</p>
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="num text-[34px] font-semibold leading-none tracking-[0.06em]">{fmtCode(info.code)}</p>
          <p className="t-footnote mt-2 truncate">at {location.host}/join</p>
        </div>
        <div className="rounded-xl bg-white p-1.5 shadow-card"><QR text={link} className="h-20 w-20" /></div>
      </div>
      <button className="btn-secondary mt-4 w-full justify-between" onClick={copy}>
        <span className="flex min-w-0 items-center gap-2"><Link2 className="h-4 w-4 shrink-0 text-ink-3" /><span className="truncate">{link.replace(/^https?:\/\//, '')}</span></span>
        {copied ? <Check className="h-4 w-4 text-good" /> : <Copy className="h-4 w-4 text-ink-3" />}
      </button>
      <div className="mt-4 border-t border-line pt-3">
        <p className="t-footnote">
          Code valid for <span className="num font-medium text-ink">{validity(info.expiresAt)}</span>. Each lesson renews it for 48 hours; the link and QR never change.
        </p>
        <div className="mt-2 flex gap-1.5">
          {([2, 7, 14] as const).map((d) => (
            <button key={d} className="btn-ghost btn-sm flex-1" disabled={busy} onClick={() => extend(d)}>Keep {d} days</button>
          ))}
        </div>
      </div>
    </div>
  );
}
