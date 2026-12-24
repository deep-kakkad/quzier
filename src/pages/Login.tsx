import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { api } from '../lib/api';
import Logo from '../components/Logo';
import { TwoTone } from '../components/ui';

export default function Login() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/login', { body: { password } });
      nav(from, { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="night grid min-h-full place-items-center bg-canvas px-5 text-ink">
      <div className="animate-fade-up w-full max-w-[400px]">
        <Logo className="text-[17px]" />
        <TwoTone className="mt-12 text-[52px]" a="Welcome back." b="Your class is waiting." />
        <p className="t-body mt-4 text-ink-2">Sign in to open your presentations.</p>
        <form onSubmit={submit} className="mt-8 space-y-3">
          <input
            id="pw" type="password" className="input h-14 rounded-full px-6 text-[17px]" autoFocus autoComplete="current-password" aria-label="Password" placeholder="Password"
            value={password} onChange={(e) => setPassword(e.target.value)}
          />
          {error && <p className="text-[13px] text-bad">{error}</p>}
          <button className="btn-primary btn-lg w-full" disabled={busy || !password}>
            {busy ? 'Signing in…' : 'Sign in'} <ArrowRight className="h-4 w-4" />
          </button>
        </form>
        <p className="t-footnote mt-10">
          Joining a class? <Link to="/join" className="font-medium text-ink underline-offset-4 hover:underline">Enter a code</Link>
        </p>
      </div>
    </div>
  );
}
