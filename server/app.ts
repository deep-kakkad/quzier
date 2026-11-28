// Builds the ClassPulse HTTP server (REST API + Socket.IO) without starting it,
// so it can run standalone (server/index.ts) or on Netlify Server (netlify/server/index.ts).
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { Server } from 'socket.io';
import type { Db } from './db.ts';
import { LiveManager } from './live.ts';
import { apiRouter } from './routes.ts';

export function createServer(db: Db, opts: { serveStatic: boolean }) {
  const app = express();
  app.set('trust proxy', 1); // behind Render / Netlify proxies
  app.disable('x-powered-by');
  const server = http.createServer(app);
  // ALLOWED_ORIGINS lets a front end on another domain (e.g. Netlify) open sockets here.
  const origins = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
  const io = new Server(server, {
    pingInterval: 10_000,
    pingTimeout: 8_000,
    cors: origins.length ? { origin: origins } : undefined,
  });
  const live = new LiveManager(db, io);

  app.get('/healthz', (_req, res) => res.json({ ok: true }));
  app.use('/api', apiRouter(db, live));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // Serve the built React app (npm run build) with SPA fallback. On Netlify the CDN does this.
  const dist = path.resolve('dist');
  if (opts.serveStatic && fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else if (opts.serveStatic) {
    app.get('/', (_req, res) => res.send('ClassPulse API is running. In dev, open the Vite server on port 5173.'));
  }

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[http] error', err);
    res.status(500).json({ error: 'Server error' });
  });

  return { app, server, io, live };
}
