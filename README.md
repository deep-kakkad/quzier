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

### Deploy free: Render + Neon

1. Create a free Postgres database at neon.tech and copy its connection string.
2. Push this folder to a GitHub repo.
3. On render.com: **New → Blueprint**, pick the repo (it reads `render.yaml`), then set
   `ADMIN_PASSWORD` and `DATABASE_URL` when prompted.
4. Render's free tier sleeps when idle — open the dashboard a few minutes before class.

Hosts must support WebSockets (Render, Railway, Fly.io, a VPS). Serverless hosts like Vercel won't work.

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
