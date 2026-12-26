# DeepMeter

A personal, Mentimeter-style live polling and quiz app for teaching (up to ~50 students).
Students join from their phone browser with a 6-digit code, QR code or link — no app, no account.

**MVP features:** password-protected teacher dashboard · slide editor (autosave) · multiple choice,
Yes/No/Maybe, quiz, true/false and heading slides · optional timers · results hidden until you reveal ·
live response counter · speed-based quiz points, leaderboard, podium + confetti · nickname with
profanity filter and duplicate check · kick a student · reconnect after refresh or Wi-Fi drop ·
every session saved with per-question accuracy and per-student scores.

**Public quizzes:** switch on “Public quiz” in a deck's Share panel and anyone can play it alone at `/q/…`.
Only finished questions with a right answer are used (a buzzer becomes “type the answer”), only first goes
count towards the crowd, and percentages appear from 30 players.

**Certificates:** *Completed* comes from a public quiz, *Passed* is given on the results page of a live class,
above a pass mark the teacher sets. Each has a random code, checked at `/c/CODE`. They keep working after the
deck or the results are deleted, and can be withdrawn.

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

### Deploy: Netlify (front end) + Render (live server) + Neon (database)

Netlify's older Free plan can't run long-lived servers, so the pieces are split:

| Piece | Where | Config |
| --- | --- | --- |
| React front end | Netlify | `netlify.toml`, `scripts/netlify-redirects.mjs` |
| API + Socket.IO server | Render (free web service) | `render.yaml` |
| Postgres | Neon (free) | `DATABASE_URL` on Render |

1. **Render:** New > Blueprint > pick this repo. When asked, set `DATABASE_URL` (Neon connection string)
   and `ADMIN_PASSWORD`. Edit `ALLOWED_ORIGINS` in `render.yaml` if your Netlify URL differs.
2. **Netlify:** set `API_ORIGIN` to the Render URL (e.g. `https://classpulse.onrender.com`) and deploy.
   `/api/*` is proxied to Render (same-origin, so the login cookie works) and browsers open live
   sockets to Render directly; the teacher's socket is authorised with a short-lived token.

Render's free server sleeps after ~15 minutes idle and takes about a minute to wake. The app waits
for it automatically, but opening the dashboard a few minutes before class avoids the delay.

Any single host that supports WebSockets (Render, Railway, Fly.io, a VPS) can also run everything:
`npm run build && npm start` serves the front end, API and sockets from one process.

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

## Paste a quiz (AI import)

“Paste a quiz” on the dashboard (and under “Add slide” in the editor) turns pasted questions, options and answers into slides. Without an API key a built-in reader handles numbered questions, lettered options, starred or “Answer:” answers, True/False and typed answers. Set `ANTHROPIC_API_KEY` on the server (Render → Environment) and Claude reads any layout instead (`ANTHROPIC_MODEL` picks the model, default `claude-haiku-5-5`).
