import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { api } from '../lib/api';
import Logo from '../components/Logo';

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
    <div className="grid min-h-full place-items-center px-4">
      <div className="animate-fade-up w-full max-w-[360px]">
        <Logo className="text-[17px]" />
        <h1 className="t-title mt-10">Welcome back</h1>
        <p className="t-body mt-1.5 text-ink-2">Sign in to open your presentations.</p>
        <form onSubmit={submit} className="mt-8 space-y-3">
          <input
            id="pw" type="password" className="input h-12 text-[16px]" autoFocus autoComplete="current-password" aria-label="Password" placeholder="Password"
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
