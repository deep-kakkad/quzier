// Netlify Server entry (long-lived Node). Netlify routes /api/*, /socket.io/* and /healthz here;
// the CDN serves the built front end from dist/.
// The http.Server is exported without listen(), so Socket.IO WebSocket upgrades work.
import { onShutdown } from '@netlify/server';
import { getConnectionString } from '@netlify/database';

process.env.NODE_ENV ||= 'production';
// Netlify Database provides the connection; its schema comes from netlify/database/migrations.
process.env.DATABASE_URL ||= getConnectionString();
process.env.SKIP_SCHEMA = '1';

// Imported after the env is set (auth reads ADMIN_PASSWORD / NODE_ENV at load time).
const { openDb } = await import('../../server/db.ts');
const { createServer } = await import('../../server/app.ts');

const db = await openDb();
const { server, io } = createServer(db, { serveStatic: false });

onShutdown(async ({ drained }) => {
  // Students and the teacher reconnect automatically to the next instance;
  // live session state is restored from the database.
  io.disconnectSockets(true);
  await drained;
  await db.close().catch(() => {});
});

export default server;
