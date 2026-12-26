import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { api } from '../lib/api';
import { Field, Stepper, useDialog } from './ui';
import { certUrl, today } from './Certificate';
import { MAX_CERT_NAME, type SessionCertificates } from '../../shared/public';
import type { SessionResults } from '../../shared/types';

/** On the results page: set the pass mark, check the names, give the certificates. */
export default function GiveCertificates({ data, total }: { data: SessionResults; total: number }) {
  const { confirm } = useDialog();
  const [given, setGiven] = useState<SessionCertificates | null>(null);
  const [teacher, setTeacher] = useState('');
  const [title, setTitle] = useState(data.title);
  const [mark, setMark] = useState(Math.max(1, Math.ceil(total * 0.6)));
  const [names, setNames] = useState<Record<string, string>>({});
  const [off, setOff] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState('');

  const load = async (first = false) => {
    const g = await api<SessionCertificates>(`/sessions/${data.id}/certificates`);
    setGiven(g);
    if (!first) return;
    setTeacher(g.teacher);
    const one = g.issued[0]?.certificate;
    if (one) { setTitle(one.title); setMark(Math.min(total, one.passMark ?? 1)); }
    setNames(Object.fromEntries(data.students.map((s) => [s.id, g.issued.find((x) => x.participantId === s.id)?.certificate.name ?? s.nickname])));
    setOff(Object.fromEntries(g.issued.filter((x) => x.withdrawn).map((x) => [x.participantId, true])));
  };
  useEffect(() => { load(true).catch((e) => setMsg(e.message)); }, [data.id]);
  if (!given) return null;

  const byId = new Map(given.issued.map((x) => [x.participantId, x]));
  const rows = data.students.filter((s) => s.correct >= mark || byId.has(s.id));
  const below = data.students.length - rows.length;
  const chosen = rows.filter((s) => s.correct >= mark && !off[s.id]);
  const changed = chosen.filter((s) => {
    const x = byId.get(s.id);
    return !x || x.withdrawn || x.certificate.name !== names[s.id]?.trim() || x.certificate.title !== title.trim() || x.certificate.teacher !== teacher.trim() || x.certificate.passMark !== mark;
  });
  const fresh = chosen.filter((s) => !byId.get(s.id) || byId.get(s.id)!.withdrawn).length;
  const live = given.issued.filter((x) => !x.withdrawn);

  const give = async () => {
    setBusy(true);
    setMsg('');
    try {
      await api(`/sessions/${data.id}/certificates`, { body: { teacher, title, passMark: mark, day: today(new Date(data.startedAt)), people: chosen.map((s) => ({ id: s.id, name: names[s.id] })) } });
      await load();
      setMsg(fresh ? `${fresh} ${fresh === 1 ? 'certificate' : 'certificates'} given.` : 'Changes saved.');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(''), 1500);
    } catch {
      setMsg('Your browser blocked copying.');
    }
  };
  const withdraw = async (id: string) => {
    const x = byId.get(id)!;
    if (!(await confirm({ title: `Withdraw ${x.certificate.name}’s certificate?`, message: 'Anyone who checks it will see that it was withdrawn. You can give it again later.', confirmLabel: 'Withdraw', destructive: true }))) return;
    await api(`/certificates/${x.certificate.code}/withdraw`, { body: { withdrawn: true } });
    setOff((o) => ({ ...o, [id]: true }));
    await load();
  };

  return (
    <section>
      <h2 className="t-title2">Certificates</h2>
      <p className="t-body mt-2 mb-5 max-w-[60ch] text-ink-2">Everyone at or above the pass mark can get one. Check the names first: students often join with a nickname.</p>
      <div className="card p-6">
        <div className="grid gap-5 sm:grid-cols-[1fr_1fr_auto]">
          <Field label="Your name, as the teacher" htmlFor="ct-teacher"><input id="ct-teacher" className="input" maxLength={60} autoComplete="name" value={teacher} onChange={(e) => setTeacher(e.target.value)} /></Field>
          <Field label="Class name" htmlFor="ct-title"><input id="ct-title" className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <div><p className="label">Pass mark</p><Stepper label="Pass mark" value={mark} onChange={setMark} steps={Array.from({ length: total }, (_, i) => i + 1)} format={(v) => `${v} of ${total}`} /></div>
        </div>
        <ul className="mt-6 space-y-1.5">
          {rows.map((s) => {
            const x = byId.get(s.id);
            const active = x && !x.withdrawn;
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-1">
                <input type="checkbox" className="mark" aria-label={`Certificate for ${names[s.id] || s.nickname}`} checked={!off[s.id] && s.correct >= mark} disabled={s.correct < mark} onChange={(e) => setOff((o) => ({ ...o, [s.id]: !e.target.checked }))} />
                <input className="input min-w-40 flex-1" aria-label={`Name for ${s.nickname}`} maxLength={MAX_CERT_NAME} value={names[s.id] ?? ''} onChange={(e) => setNames((n) => ({ ...n, [s.id]: e.target.value }))} />
                <span className="num w-20 text-right text-[15px] text-ink-2">{s.correct} of {total}</span>
                {active ? (
                  <span className="flex gap-1.5 max-sm:w-full max-sm:pl-9">
                    <button className="btn-secondary btn-sm bg-surface-2" onClick={() => copy(s.id, certUrl(x.certificate.code))}>{copied === s.id ? 'Copied' : 'Copy link'}</button>
                    <button className="btn-ghost btn-sm" onClick={() => withdraw(s.id)}>Withdraw</button>
                  </span>
                ) : <span className="text-[14px] text-ink-2 sm:w-[11.5rem]">{x ? 'Withdrawn' : ''}</span>}
              </li>
            );
          })}
        </ul>
        {!rows.length && <p className="text-[15px] text-ink-2">Nobody reached {mark} of {total}.</p>}
        {below > 0 && rows.length > 0 && <p className="t-footnote mt-3">{below} {below === 1 ? 'student is' : 'students are'} below the pass mark.</p>}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button className="btn-primary" onClick={give} disabled={busy || !changed.length || !teacher.trim() || !title.trim()}>
            {busy ? 'One moment…' : fresh ? `Give ${fresh} ${fresh === 1 ? 'certificate' : 'certificates'}` : changed.length ? 'Save changes' : live.length ? 'All given' : 'Give certificates'}
          </button>
          {live.length > 0 && (
            <button className="btn-secondary bg-surface-2" onClick={() => copy('all', live.map((x) => `${x.certificate.name}: ${certUrl(x.certificate.code)}`).join('\n'))}>
              {copied === 'all' ? <><Check className="h-4 w-4" strokeWidth={2.75} /> Copied</> : <><Copy className="h-4 w-4" /> Copy all links</>}
            </button>
          )}
          <p className="text-[14px] font-medium text-ink-2" role="status">{msg || (!teacher.trim() ? 'Add your name to give them.' : '')}</p>
        </div>
        <p className="t-footnote mt-4 max-w-[62ch]">Students who still have the lesson open on their phone get theirs there. Send everyone else their link.</p>
      </div>
    </section>
  );
}
