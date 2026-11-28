# ClassPulse

A personal, Mentimeter-style live polling and quiz app for teaching (up to ~50 students).
Students join from their phone browser with a 6-digit code, QR code or link — no app, no account.

**MVP features:** password-protected teacher dashboard · slide editor (autosave) · multiple choice,
Yes/No/Maybe, quiz, true/false and heading slides · optional timers · results hidden until you reveal ·
live response counter · speed-based quiz points, leaderboard, podium + confetti · nickname with
profanity filter and duplicate check · kick a student · reconnect after refresh or Wi-Fi drop ·
every session saved with per-question accuracy and per-student scores.

## Run locally

```bash
npm install
npm run dev
```

- Teacher: http://localhost:5173 (dev password: `classpulse`)
- Students on the same Wi-Fi: open `http://<your-laptop-ip>:5173/join`. The QR code uses the address
  in your browser bar, so open the teacher view via your LAN IP too if students will scan it.
- Data is stored in `./data/pglite` (embedded Postgres, nothing to install).

## Production

```bash
npm run build
ADMIN_PASSWORD=your-secret npm start      # serves on $PORT (default 3001)
```

| Variable | Required | Purpose |
| --- | --- | --- |
| `ADMIN_PASSWORD` | yes (production) | Teacher login password |
| `DATABASE_URL` | recommended | Postgres connection string (e.g. Neon free tier). Without it, data goes to `./data/pglite`, which is wiped on hosts with ephemeral disks |
| `SESSION_SECRET` | optional | Extra secret for signing the login cookie |
| `PORT` | optional | Port to listen on |

### Deploy: Netlify (host) + Neon (database)

The Netlify setup is in `netlify.toml`: the CDN serves `dist/`, and a long-running Netlify Server
(`netlify/server/index.ts`) handles `/api/*`, `/socket.io/*` (WebSockets) and `/healthz`.

1. Create a free Postgres database at neon.tech, in the AWS Europe Central (Frankfurt) region to match
   the server region in `netlify.toml`. Copy the connection string.
2. In Netlify > Project configuration > Environment variables, set `DATABASE_URL` (the Neon string),
   `ADMIN_PASSWORD` and `SESSION_SECRET`.
3. Deploy (connect the GitHub repo, or `netlify deploy --prod`). Tables are created on first start.

Netlify Server is in Early Access and stops after 5 minutes idle; the first request after that is a
cold start of a few seconds. Live sessions are restored from the database, so nothing is lost.

### Alternative: Render + Neon

`render.yaml` is included: **New > Blueprint** on render.com, then set `ADMIN_PASSWORD` and `DATABASE_URL`.

Any host that supports WebSockets works (Netlify Server, Render, Railway, Fly.io, a VPS).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Server (port 3001, auto-reload) + Vite (port 5173) |
| `npm run build` | Build the front end into `dist/` |
| `npm start` | Production server (API + sockets + built front end) |
| `npm test` | Unit tests (scoring, ranking, profanity filter) |
| `npm run typecheck` | TypeScript check |

## Code map

- `server/index.ts` – Express + Socket.IO entry point
- `server/live.ts` – live session engine (phases, timers, answers, scoring, reconnects)
- `server/routes.ts` – REST API (presentations, sessions, results, login)
- `server/db.ts` – Postgres / PGlite access and schema
- `shared/types.ts` – types shared by server and browser
- `src/pages/` – Login, Dashboard, Editor, Present (projector), Join (student phone), Results

## Roadmap

- **Phase 2:** rating scale, ranking, type-the-answer, image slides, Q&A with upvotes, emoji reactions,
  "I'm confused" meter, hide answers, dots chart, folders, duplicate deck
- **Phase 3:** PDF report export, richer reports, theme presets + custom colours, light/dark toggle
