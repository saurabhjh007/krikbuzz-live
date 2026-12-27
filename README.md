# Krikbuzz Live — AI-Powered Real-Time Cricket Match Centre

Production-quality, full-stack live cricket match centre built for **Round 2 of the India AI Open Full Stack Developer Challenge**.

---

## Features

### Implemented
- **Authentication & RBAC:** JWT (`HS256`) authentication with `bcryptjs` password hashing, server-side DB role hydration (`USER` / `ADMIN`), duplicate-email protection, and auth rate limiting.
- **Persistent Cricket Engine:** Accurate cricket scoring from immutable `Ball` documents (legal vs. illegal deliveries, wides, no-balls, byes, leg-byes, penalties, dismissal rules, independent innings, integer-scaled run rates, overs in cricket notation).
- **Atomic Persistent Sequencing:** Monotonic `seq` numbers allocated via MongoDB atomic `$inc` on `Match.lastSeq`, enforced with unique compound index `{ matchId: 1, seq: 1 }`.
- **Continuous Demo Simulator:** Automatically simulates `matchId = "demo"` (≤ 3s/ball), supports innings transitions and indefinite match cycles without resetting `lastSeq`, prevents duplicate loops, and halts immediately on persistence failure.
- **Native WebSocket Real-Time Stream:** Required `/ws?matchId=<id>&since=<seq>` contract with gapless buffered replay, zero duplicate deliveries, 30s heartbeat cleanup, and live fanout in `< 1s`.
- **Over Predictions & Leaderboard:** `0-5`, `6-10`, and `11+` run buckets with over-start locking, automatic scoring (`10` exact / `3` adjacent / `0` miss), unique DB constraint (1 pick/user/over), and live ranked leaderboard aggregation.
- **Fan Chat & Moderation:** Real-time chat over WebSockets with per-user sliding-window rate limiting (**5 messages / 10 seconds**) and AI-backed moderation returning HTTP `422` for abusive messages.
- **Gemini AI Integration (`@google/genai`):**
  - Asynchronous ball commentary (never blocks delivery broadcast) with deterministic fallback.
  - Grounded **Ask the Match** assistant (`POST /api/matches/:id/ask`) answering strictly from backend-computed MongoDB statistics.
  - AI innings summary (`GET /api/matches/:id/summary`).
  - Gemini chat moderation provider with deterministic baseline + safe fallback.
- **Modern Responsive UI:** Dark broadcast-grade interface built with React, Vite, Tailwind CSS v4, Lucide icons, and Recharts (desktop 12-col Match Centre + mobile tab navigation).

### Planned Improvements
- Multi-node WebSocket fanout via Redis Pub/Sub (or managed WebSocket edge layer).
- Live Gemini API integration tests once `GEMINI_API_KEY` is configured in the deployment environment.
- Multi-match creation/management UI inside the Admin Console.
- Pagination & virtualized rendering for very long commentary feeds.

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Frontend (React + Vite + Vercel)"]
    UI["Match Centre UI"]
    WSClient["Native WebSocket Hook (lastSeq + backoff)"]
  end

  subgraph Server["Backend (Node.js + Express 5 + Render)"]
    API["REST API (/api/*)"]
    WSS["Native WS Server (/ws?matchId&since)"]
    Engine["Cricket Engine + Score Calculator"]
    Sim["Demo Match Simulator (singleton)"]
    AI["Gemini AI Service (@google/genai)"]
  end

  DB[("MongoDB Atlas")]
  Gemini["Google Gemini API"]

  UI -->|HTTPS + JWT| API
  WSClient <-->|WSS| WSS
  Sim --> Engine
  Engine -->|Atomic $inc + Ball write| DB
  Engine -->|onBallPersisted| WSS
  Engine -.->|async commentary| AI
  API --> DB
  API --> AI
  AI --> Gemini
```

---

## Technology Stack

- **Frontend:** React 19, Vite 8, JavaScript (ES6+), Tailwind CSS 4, React Router 7, Axios, Lucide React, Recharts, Native WebSocket API
- **Backend:** Node.js (ESM), Express 5, Mongoose 9, `ws`, `bcryptjs`, `jsonwebtoken`, `helmet`, `cors`, `express-rate-limit`, `dotenv`
- **AI:** Google Gemini API via official `@google/genai` SDK (backend-only)
- **Database:** MongoDB Atlas
- **Deployment:** Vercel (frontend) · Render (backend)

---

## Folder Structure

```text
krikbuzz-live/
├── render.yaml
├── README.md
├── backend/
│   ├── .env.example
│   ├── package.json
│   ├── scripts/
│   │   ├── promoteAdmin.js
│   │   └── wsLoadTest.js
│   ├── src/
│   │   ├── app.js
│   │   ├── server.js
│   │   ├── config/          (env.js, db.js)
│   │   ├── models/          (User, Match, Ball, Prediction, ChatMessage)
│   │   ├── controllers/     (auth, match, prediction, chat, ai)
│   │   ├── routes/          (auth, match, prediction, chat, ai)
│   │   ├── middleware/      (auth, role, error, rateLimit)
│   │   ├── services/        (cricketEngine, prediction, leaderboard, chatModeration, aiClient, aiCommentary, matchQA)
│   │   ├── websocket/       (connectionManager, websocketServer)
│   │   ├── simulator/       (matchSimulator)
│   │   └── utils/           (scoreCalculator, asyncHandler)
│   └── tests/               (auth, scoreCalculator, cricketEngine, websocket, predictionsAndChat, ai)
└── frontend/
    ├── .env.example
    ├── vercel.json
    ├── vite.config.js
    └── src/
        ├── App.jsx
        ├── index.css
        ├── context/         (authContextObject.js, AuthContext.jsx)
        ├── hooks/           (useAuth, useWebSocket, useMatch)
        ├── services/        (api, authService, matchService)
        ├── utils/           (formatters)
        ├── components/      (layout, common, scoreboard, match, commentary, predictions, leaderboard, chat, ai)
        └── pages/           (Home, MatchCentre, Leaderboard, Login, Signup, Profile, AdminDashboard, NotFound)
```

---

## Local Setup

### 1. Backend
```bash
cd backend
npm install
cp .env.example .env
# Fill in MONGODB_URI, JWT_SECRET, and optionally GEMINI_API_KEY
npm run dev
```

To promote an existing signed-up user to `ADMIN`:
```bash
npm run promote-admin -- admin@example.com
```

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```
The Vite dev server proxies `/api` and `/ws` to `http://localhost:5000`. Open `http://localhost:5173`.

---

## Environment Variables

### Backend (`backend/.env`)
| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `NODE_ENV` | No | `development` | `development`, `production`, or `test` |
| `PORT` | No | `5000` | HTTP + WebSocket port |
| `MONGODB_URI` | Yes (prod) | — | MongoDB Atlas SRV connection string |
| `JWT_SECRET` | Yes (prod) | — | Strong random secret (32+ chars in prod) |
| `JWT_EXPIRES_IN` | No | `7d` | JWT expiration |
| `CORS_ORIGIN` | No | `http://localhost:5173` | Comma-separated allowed origins |
| `DEMO_MATCH_ID` | No | `demo` | Primary continuous simulated match ID |
| `SIMULATION_INTERVAL_MS` | No | `3000` | Delivery interval (capped ≤ `3000ms`) |
| `GEMINI_API_KEY` | No | — | Google Gemini API key (backend only) |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Gemini model ID (swappable) |
| `GEMINI_MAX_RPM` | No | `8` | Shared per-instance Gemini RPM cap (Free Tier safe) |

### Frontend (`frontend/.env`)
| Variable | Required | Description |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Prod | e.g. `https://krikbuzz-live-backend.onrender.com/api` |
| `VITE_WS_BASE_URL` | Optional | e.g. `wss://krikbuzz-live-backend.onrender.com` (derived from API URL if omitted) |

---

## REST API Contract

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns exact `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | Registers `USER`, returns `{ token, user }` |
| `POST` | `/api/auth/login` | Public | Verifies credentials, returns `{ token, user }` |
| `GET` | `/api/auth/me` | JWT | Hydrates current authenticated user |
| `GET` | `/api/matches` | Public | Lists matches with live scoreboard summary |
| `GET` | `/api/matches/:id/details` | Public | Full backend-calculated stats, batters, bowlers, overs |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [] }` with `seq > since` ascending |
| `GET` | `/api/matches/:id/win-probability` | Public | Latest Monte Carlo win probability + real history snapshots |
| `POST` | `/api/matches/:id/predictions` | JWT | Submit `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET` | `/api/matches/:id/predictions/me` | JWT | Current user's prediction history |
| `GET` | `/api/matches/:id/leaderboard` | Public | Ranked prediction leaderboard |
| `GET` | `/api/matches/:id/chat` | Public | Last 50 accepted chat messages |
| `POST` | `/api/matches/:id/chat` | JWT | Rate-limited (5/10s), AI-moderated (`422` if abusive) |
| `POST` | `/api/matches/:id/ask` | Public | Grounded Q&A returning `{ answer }` |
| `GET` | `/api/matches/:id/summary` | Public | AI / grounded match summary |
| `POST` | `/api/matches/:id/simulate` | ADMIN | `{ action: "step" \| "start" \| "stop" }` |

---

## WebSocket Contract

Connect to:
```text
wss://<host>/ws?matchId=demo&since=100
```

**Delivery event:**
```json
{
  "type": "ball",
  "seq": 101,
  "ball": { "matchId": "demo", "seq": 101, "innings": 1, "over": 12, "ball": 3, "runs": 4, "...": "..." }
}
```
Other live broadcast event types:
- `{ "type": "win_probability", "data": { ... } }`
- `{ "type": "chat", "message": { ... } }`
- `{ "type": "leaderboard", "matchId": "...", "over": 4, "leaderboard": [...] }`
- `{ "type": "commentary", "matchId": "...", "seq": 101, "commentary": "...", "source": "gemini" }`

---

## Database Design & Indexes

- **`User`:** unique `email`, `passwordHash` (`select: false`), `role` (`USER | ADMIN`).
- **`Match`:** unique `matchId`, `status` index, `updatedAt` index, persistent atomic `lastSeq`, `cycle`, independent `inningsScores`, `simulationState`.
- **`Ball`:** immutable append-only; unique compound index `{ matchId: 1, seq: 1 }`; query index `{ matchId: 1, cycle: 1, innings: 1, over: 1, seq: 1 }`.
- **`Prediction`:** unique compound index `{ matchId: 1, cycle: 1, userId: 1, innings: 1, over: 1 }`; locking/scoring & leaderboard indexes.
- **`ChatMessage`:** `{ matchId: 1, createdAt: -1 }`.

---

## Security Decisions

- Passwords hashed with `bcryptjs` (10 rounds); `passwordHash` excluded from queries by default.
- JWT verified with explicit `HS256` algorithm and hydrated from MongoDB on every protected request (stale or client-supplied roles are never trusted).
- Strict CORS origin allowlist, `helmet()` security headers, `trust proxy`, `100kb` JSON body limit, global & auth rate limiting, and per-user chat rate limiting (5 msgs / 10s).
- `GEMINI_API_KEY` stays strictly on the backend; no `.env` files committed.

---

## Technical Walkthrough

### 1. How reconnect recovery works
When a client connects to `/ws?matchId=demo&since=100`, the server registers the socket in `REPLAYING` mode with an empty `buffer` **before** issuing any async database query. Any live balls broadcast during the MongoDB replay query are buffered on that client object instead of sent out-of-order. Once `getBallsSince('demo', 100)` resolves, the server synchronously sends all persisted balls with `seq > lastSentSeq` in ascending order, sorts and deduplicates `client.buffer` against `lastSentSeq`, flushes new buffered events, and flips the client to `LIVE` mode—all within one Node event-loop turn (zero gaps, zero duplicates).

### 2. How ball sequence numbers are generated
`Match.lastSeq` lives in MongoDB—never solely in memory. Every delivery calls `Match.findOneAndUpdate({ matchId }, { $inc: { lastSeq: 1 } }, { returnDocument: 'after' })`. MongoDB guarantees atomic uniqueness under concurrency and durability across restarts. A unique compound index `{ matchId: 1, seq: 1 }` on `Ball` acts as a hard database safety net. When the continuous `demo` match finishes a game and begins a new `cycle`, `lastSeq` keeps incrementing monotonically so replay cursors never reset or break.

### 3. How cricket scores are calculated
`scoreCalculator.js` treats `Ball` documents as the source of truth. Wides and no-balls never increment `legalBalls`; byes, leg-byes, and normal deliveries do. Overs are formatted from integer `legalBalls` (`Math.floor(b / 6) + "." + (b % 6)`). Run rate uses integer scaling `Math.round((runs * 600) / legalBalls) / 100` to avoid decimal-over bugs and floating-point drift. Batter stats exclude wides from balls faced; bowler stats exclude byes, leg-byes, penalties, and run-outs.

### 4. How prediction scoring works
Submissions are accepted only before the target over has any delivery in MongoDB (legal or illegal). A unique index enforces one immutable pick per user per over per cycle. As soon as the first delivery of an over persists, `OPEN` predictions become `LOCKED`. When the 6th legal ball lands (or innings ends all-out), actual runs are summed from stored `Ball` records: exact bucket = `10` pts, adjacent bucket = `3` pts, otherwise `0` pts.

### 5. How AI hallucinations are prevented
Gemini never calculates authoritative match statistics. `buildVerifiedMatchContext()` queries MongoDB and computes every metric (score, wickets, overs, CRR, target, RRR, top batter, top bowler, last over sequence) in backend code. Gemini receives only that verified JSON snapshot with strict system instructions to answer solely from it or state that data is unavailable. When `GEMINI_API_KEY` is absent or times out, a deterministic grounded responder answers directly from the same verified context and refuses out-of-scope questions.

### 6. How the system can scale to 100,000 fans
1. **Separate ingestion from fanout:** Keep one leader simulator/scorer worker (protected by a distributed lease in MongoDB/Redis) writing deliveries and publishing `{ type: 'ball', seq, ball }` to Redis Pub/Sub or Kafka.
2. **Horizontally scale stateless WS gateways:** Run ~20–40 Node/uWebSockets gateway pods (~2.5k–5k sockets each behind an L4/L7 LB with keep-alive tuning), all subscribing to Redis Pub/Sub for in-memory fanout.
3. **Cache replay windows:** Cache the latest 300 balls per match in Redis sorted sets so reconnect replays (`?since=<seq>`) avoid hitting MongoDB Atlas under thundering-herd reconnect storms (add client jitter to exponential backoff).
4. **Throttle derived reads:** Materialize match details & leaderboard snapshots on write into Redis so 100k viewers opening the Match Centre hit CDN/Redis instead of aggregating MongoDB.

---

## AI Win Probability Predictor — Model Assumptions & Calibration

- **Simulation Count:** Configurable via `WIN_PROB_SIMULATIONS` in `backend/.env` (default `10000`). Can also be overridden per call in `computeWinProbability(..., { simulationCount })`.
- **Baseline Delivery Weights:** Defined in `DEFAULT_DELIVERY_OUTCOMES` inside `backend/src/services/winProbabilityService.js` (`wide: 0.04`, `no-ball: 0.02`, `wicket: 0.05`, `0: 0.30`, `1: 0.32`, `2: 0.10`, `3: 0.02`, `4: 0.10`, `6: 0.05`), with modest lower-order adjustment when `wickets >= 7`.
- **Statistical Honesty:** This is an **uncalibrated simulation-based estimate**, not trained on historical cricket datasets. During the 1st innings (no chase target), `available` is explicitly `false` alongside a simulation-based projected score so no fake win percentage is fabricated.
- **Non-Blocking Execution:** Simulations yield to the Node event loop every `2,500` iterations (`CHUNK_SIZE`), cache/deduplicate by `(matchId, cycle, seq)`, and run Gemini explanations asynchronously without ever altering the numerical percentages or delaying ball broadcasts.
- **Future Historical Calibration:** Replace `DEFAULT_DELIVERY_OUTCOMES` / `buildCumulativeOutcomes()` with empirical phase-, venue-, and wicket-bucket transition probabilities (e.g., powerplay overs `0–5`, middle `6–14`, death `15–19`) fitted from historical ball-by-ball datasets (such as Cricsheet) and validate calibration via Brier score / log-loss reliability curves.

---

## Gemini AI Request & Quota Management

To stay safely within Google Gemini Free Tier limits (`15 RPM` on `gemini-3.5-flash-lite`) while simulating deliveries every `3s`:

- **Centralized Shared Limiter (`geminiRateLimiter.js`):** All AI callers share a sliding-window limiter capped at **`8` requests/minute** (`GEMINI_MAX_RPM=8`), reserving `2` slots for interactive user requests (`Ask the Match`, `Chat Moderation`) over background AI tasks.
- **Deduplication & Caching:** Concurrent identical requests share one in-flight Promise via `dedupeKey`, and identical state queries reuse a `30s` result cache.
- **Selective AI Commentary:** Gemini commentary runs asynchronously only on wickets, boundaries (`4`/`6`), end-of-over balls, and `50`-run team milestones; routine deliveries use deterministic templates.
- **Selective Win Probability Explanations:** Numeric Monte Carlo probabilities calculate and broadcast on **every** ball immediately; Gemini explanations run asynchronously only on chase start, wickets, boundaries, `>= 5%` probability swings, match completion, or at a controlled interval (`>= 6` balls and `>= 20s`).
- **HTTP 429 Cooldown & Fallbacks:** Upstream `429` / `RESOURCE_EXHAUSTED` responses respect `Retry-After` and apply exponential backoff with jitter (`15s → 30s → 60s → 120s`), blocking further Gemini calls during cooldown while deterministic fallbacks keep commentary, Ask the Match, chat moderation, and win probability running without ever delaying cricket simulation or WebSockets.

---

## Testing & Load Testing

```bash
# Run full backend unit + MongoDB Atlas integration suite (59 tests)
cd backend && npm test

# Benchmark Monte Carlo win probability latency & event-loop lag
cd backend && npm run benchmark:winprob

# Run 50-client concurrent WebSocket load test against a running server
cd backend && npm run loadtest:ws

# Frontend ESLint & production build
cd frontend && npm run lint && npm run build
```

---

## Deployment

- **MongoDB Atlas:** Create cluster, allow Render egress IPs (or `0.0.0.0/0` with strong DB user password), copy SRV URI into `MONGODB_URI`.
- **Render (Backend):** Connect repo using `render.yaml` (`rootDir: backend`, `startCommand: npm start`, `healthCheckPath: /api/health`). Set `MONGODB_URI`, `JWT_SECRET`, `CORS_ORIGIN` (your Vercel URL), and `GEMINI_API_KEY`.
- **Vercel (Frontend):** Set root directory to `frontend`, framework Vite (`vercel.json` handles SPA routing). Set `VITE_API_BASE_URL` to `https://<your-render-app>.onrender.com/api`.
