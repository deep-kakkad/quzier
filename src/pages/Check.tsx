// Checks a certificate: whatever the picture says, this page shows what DeepMeter saved.
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError, api } from '../lib/api';
import Logo from '../components/Logo';
import { CertificateCard, PictureSource, certDate, useCertificatePicture } from '../components/Certificate';
import { useDialog } from '../components/ui';
import { CODE_LENGTH, cleanCode, type Certificate, type CertificateLookup } from '../../shared/public';

type State = 'type' | 'loading' | 'none' | 'withdrawn' | 'offline' | Certificate;

export default function Check() {
  const code = cleanCode(useParams().code ?? '');
  const nav = useNavigate();
  const { confirm } = useDialog();
  const [typed, setTyped] = useState(code);
  const [state, setState] = useState<State>(code ? 'loading' : 'type');
  const [teacher, setTeacher] = useState(false);
  const cert = typeof state === 'object' ? state : null;
  const pic = useCertificatePicture(cert);

  useEffect(() => {
    setTyped(code);
    if (code.length < CODE_LENGTH) return setState(code ? 'none' : 'type');
    let off = false;
    setState('loading');
    api<CertificateLookup>(`/certificates/${code}`)
      .then((r) => !off && setState(r.withdrawn ? 'withdrawn' : r.certificate))
      .catch((e) => !off && setState(e instanceof ApiError && e.status === 404 ? 'none' : 'offline'));
    api<{ authed: boolean }>('/me').then((r) => !off && setTeacher(r.authed)).catch(() => {});
    return () => { off = true; };
  }, [code]);

  // Students' names stay out of search engines.
  useEffect(() => {
    const m = document.createElement('meta');
    m.name = 'robots';
    m.content = 'noindex';
    document.head.append(m);
    document.title = 'Check a certificate · DeepMeter';
    return () => { m.remove(); document.title = 'DeepMeter'; };
  }, []);

  const withdraw = async () => {
    if (!cert || !(await confirm({ title: `Withdraw ${cert.name}’s certificate?`, message: 'Anyone who checks it will see that it was withdrawn.', confirmLabel: 'Withdraw', destructive: true }))) return;
    await api(`/certificates/${cert.code}/withdraw`, { body: { withdrawn: true } });
    setState('withdrawn');
  };

  const passed = cert?.kind === 'passed';
  const facts: [string, string][] = !cert ? [] : passed
    ? [['Name', cert.name], ['Class', cert.title], ['Score', `${cert.correct} of ${cert.total}, pass mark ${cert.passMark}`], ['Teacher', `${cert.teacher}, who approved the name`], ['Date', certDate(cert.day)]]
    : [['Name', `${cert.name}, typed by the player`], ['Quiz', cert.title], ['Score', `${cert.correct} of ${cert.total}`], ['Try', cert.tryNo === 1 ? 'First on that device' : `Number ${cert.tryNo} on that device`], ['Teacher', 'None, played alone'], ['Date', certDate(cert.day)]];
  const [head, text] = cert
    ? ['This one is real.', passed ? `${cert.name} passed a live class on DeepMeter.` : `${cert.name} finished a public quiz on DeepMeter.`]
    : state === 'none' ? ['No certificate has this code.', 'Check for a typing mistake. If the code matches the picture you were sent, that certificate wasn’t made by DeepMeter.']
    : state === 'withdrawn' ? ['This one was withdrawn.', 'It was a real certificate, but it no longer counts.']
    : state === 'offline' ? ['Couldn’t check it.', 'Look at your internet and try again.']
    : state === 'loading' ? ['Checking…', '']
    : ['Is it real?', 'Type the 8 characters printed on the certificate.'];

  return (
    <div className="pq" data-s={cert ? 'result' : 'cert'}>
      <div className="pq-page">
        <Logo className="pq-logo text-[16px]" />
        <h1 className="pq-check" role="status">{head}</h1>
        {text && <p className="mt-3.5 text-[18px] leading-[1.35]">{text}</p>}
        {cert ? (
          <>
            <dl className="pq-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            <div className="mt-6 overflow-hidden rounded-3xl"><CertificateCard c={cert} /></div>
            <div className="pq-pair mt-3">
              <button className="pq-pill pq-white" onClick={pic.save} disabled={pic.busy}>{pic.busy ? 'One moment…' : 'Save picture'}</button>
              <button className="pq-pill" onClick={pic.share} disabled={pic.busy}>Share</button>
            </div>
            <p className="mt-3 min-h-6 text-center text-[15px] font-semibold" role="status">{pic.note}</p>
            {teacher && <button className="h-11 text-[15px] font-semibold underline underline-offset-4" onClick={withdraw}>Withdraw this certificate</button>}
            <PictureSource c={cert} source={pic.ref} />
          </>
        ) : state !== 'loading' && (
          <form className="pq-foot" onSubmit={(e) => { e.preventDefault(); if (state === 'offline' && typed === code) location.reload(); else nav(`/c/${typed}`); }}>
            <label className="text-[15px] font-semibold" htmlFor="cert-code">Certificate code</label>
            <input id="cert-code" className="pq-type tracking-[0.08em]" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={typed} onChange={(e) => setTyped(cleanCode(e.target.value))} />
            <button className="pq-pill" disabled={typed.length < CODE_LENGTH || (typed === code && state !== 'offline')}>{state === 'offline' ? 'Try again' : 'Check it'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
