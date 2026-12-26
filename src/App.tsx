import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './lib/api';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Editor from './pages/Editor';
import Present from './pages/Present';
import Join from './pages/Join';
import Results from './pages/Results';
import PublicQuiz from './pages/PublicQuiz';
import Check from './pages/Check';
import { DialogProvider } from './components/ui';

function RequireAuth({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'loading' | 'in' | 'out'>('loading');
  const loc = useLocation();
  useEffect(() => {
    api<{ authed: boolean }>('/me')
      .then((r) => setState(r.authed ? 'in' : 'out'))
      .catch(() => setState('out'));
  }, []);
  if (state === 'loading') return <div className="grid h-full place-items-center text-ink-3">Loading…</div>;
  if (state === 'out') return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <>{children}</>;
}

export default function App() {
  return (
    <DialogProvider>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/join" element={<Join />} />
      <Route path="/join/:code" element={<Join />} />
      <Route path="/q/:pid" element={<PublicQuiz />} />
      <Route path="/c" element={<Check />} />
      <Route path="/c/:code" element={<Check />} />
      <Route path="/" element={<RequireAuth><Dashboard /></RequireAuth>} />
      <Route path="/edit/:id" element={<RequireAuth><Editor /></RequireAuth>} />
      <Route path="/present/:sessionId" element={<RequireAuth><Present /></RequireAuth>} />
      <Route path="/results/:sessionId" element={<RequireAuth><Results /></RequireAuth>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </DialogProvider>
  );
}
