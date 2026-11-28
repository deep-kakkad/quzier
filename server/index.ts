// ClassPulse server: REST API + Socket.IO + the built front end, in one process.
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { Server } from 'socket.io';
import { openDb } from './db.ts';
import { LiveManager } from './live.ts';
import { apiRouter } from './routes.ts';

const PORT = Number(process.env.PORT ?? 3001);

const db = await openDb();
const app = express();
app.set('trust proxy', 1); // behind Render / other proxies
app.disable('x-powered-by');
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10_000, pingTimeout: 8_000 });
const live = new LiveManager(db, io);

app.get('/healthz', (_req, res) => res.json({ ok: true }));
app.use('/api', apiRouter(db, live));
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// Serve the built React app (npm run build) with SPA fallback.
const dist = path.resolve('dist');
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  app.get('/', (_req, res) => res.send('ClassPulse API is running. In dev, open the Vite server on port 5173.'));
}

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[http] error', err);
  res.status(500).json({ error: 'Server error' });
});

server.listen(PORT, () => console.log(`[server] ClassPulse listening on http://localhost:${PORT}`));

const shutdown = async () => {
  io.close();
  server.close();
  await db.close().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
