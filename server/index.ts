// Standalone entry: `npm start` (Render, a VPS, or local dev).
import { openDb } from './db.ts';
import { createServer } from './app.ts';

const PORT = Number(process.env.PORT ?? 3001);
const db = await openDb();
const { server, io } = createServer(db, { serveStatic: true });

server.listen(PORT, () => console.log(`[server] ClassPulse listening on http://localhost:${PORT}`));

const shutdown = async () => {
  io.close();
  server.close();
  await db.close().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
