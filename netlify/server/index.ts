// Netlify Server entry (long-lived Node). Netlify routes /api/*, /socket.io/* and /healthz here;
// the CDN serves the built front end from dist/.
// The http.Server is exported without listen(), so Socket.IO WebSocket upgrades work.
// Database: a Neon (or any) Postgres connection string in the DATABASE_URL environment variable.
import { onShutdown } from '@netlify/server';

process.env.NODE_ENV ||= 'production';
if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set. Add your Neon connection string in Netlify > Project configuration > Environment variables.');
}

// Imported after the env is set (auth reads ADMIN_PASSWORD / NODE_ENV at load time).
const { openDb } = await import('../../server/db.ts');
const { createServer } = await import('../../server/app.ts');

const db = await openDb(); // creates tables on first start (CREATE TABLE IF NOT EXISTS)
const { server, io } = createServer(db, { serveStatic: false });

onShutdown(async ({ drained }) => {
  // Students and the teacher reconnect automatically to the next instance;
  // live session state is restored from the database.
  io.disconnectSockets(true);
  await drained;
  await db.close().catch(() => {});
});

export default server;
