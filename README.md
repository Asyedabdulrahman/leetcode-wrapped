# LeetCode Wrapped

Type a LeetCode username and get the year replayed as a story (submissions, streaks, contests, languages, topics), then a shareable 1080×1920 card in four styles. Includes a head-to-head compare.

How it works, request flow and design decisions: **[ARCHITECTURE.md](ARCHITECTURE.md)**. Going live: **[DEPLOY.md](DEPLOY.md)**.

```
frontend/   Next.js 15 + Tailwind 4 + Framer Motion   (pages, story, cards, PNG export)
backend/    Rust (axum + tokio + moka)                (LeetCode fetch, stats, cache, rate limits)
```

## Run locally

```bash
# 1. API — MOCK_MODE=1 serves realistic fake data, no LeetCode calls
cd backend
MOCK_MODE=1 cargo run --release          # http://localhost:8080

# 2. Web
cd frontend
npm install
npm run dev                               # http://localhost:3000  (proxies /api → :8080)
```

On Windows PowerShell, run each command on its own line (`&&` isn't supported), and set mock mode with `$env:MOCK_MODE="1"`.

Drop `MOCK_MODE=1` to use real LeetCode data. In mock mode, any username starting with `missing` returns "not found", for testing the error screen.

Tests: `cd backend && cargo test`

## Pages

| Route | What |
|---|---|
| `/` | Landing: live "unwrapping right now" bar, hero + username input, "Missed last year?", counter + recent avatars, example gallery, head-to-head form |
| `/u/:username?year=2025` | Story (tap/arrow keys/hold to pause/skip), then card studio: 4 styles, colour variants, Download PNG, native share, X, LinkedIn, copy link |
| `/vs/:a/:b` | Head-to-head scoreboard |
| `/demo` | Story + card with a fictional profile |

## API

| Endpoint | Notes |
|---|---|
| `GET /api/wrapped/:username?year=` | Full wrapped summary. Cached 6h. 404 for unknown users (cached 10 min) |
| `GET /api/compare/:a/:b?year=` | Both summaries, fetched in parallel |
| `GET /api/stats` | `activeNow`, `totalWrapped`, `recent` |
| `GET /api/health` | Liveness |

### How it stays robust and cheap

- **One upstream call per user per 6h.** moka cache with `try_get_with`: 100 people opening the same profile at once share one LeetCode request.
- **Upstream protection.** At most `MAX_UPSTREAM_CONCURRENCY` (default 8) requests to LeetCode at a time. Retries with backoff on timeouts, 429 and 5xx. 10s timeout.
- **No long hangs in a spike.** A request waits at most `QUEUE_WAIT_SECS` (15s) for a LeetCode slot, then gets a fast 503 "busy". The browser retries quietly up to 3 times.
- **Abuse protection.** Per-IP limit (default 30/min) on wrapped/compare. Strict username and year validation.
- **Never crashes on bad data.** All LeetCode fields are optional/defaulted. A malformed calendar becomes an empty year.
- **Graceful shutdown.** Stats are saved atomically (temp file + rename) every 60s and on SIGTERM.
- **CDN-friendly.** Wrapped responses send `Cache-Control: public, max-age=600, s-maxage=3600`.
- **Measured** (mock mode, 4 vCPU): 5,000 distinct users computed in 0.46s (~11k req/s); 20,000 cached requests in 0.74s (~27k req/s); ~34 MB RAM with 5,000 profiles cached. The real ceiling is LeetCode's rate limits, which the cache and concurrency cap are there to respect.

### Environment variables (backend)

| Var | Default |
|---|---|
| `PORT` | 8080 |
| `MOCK_MODE` | off |
| `ALLOWED_ORIGINS` | `http://localhost:3000` (comma-separated; only needed if the browser calls the API directly) |
| `CACHE_TTL_SECS` / `CACHE_CAPACITY` | 21600 / 50000 |
| `NOT_FOUND_TTL_SECS` | 600 |
| `MAX_UPSTREAM_CONCURRENCY` | 8 |
| `QUEUE_WAIT_SECS` | 15 |
| `UPSTREAM_TIMEOUT_SECS` | 10 |
| `RATE_LIMIT_PER_MIN` | 30 |
| `TRUST_PROXY` | off. Turn on behind a reverse proxy, so the per-IP limit uses the last `X-Forwarded-For` hop (on in `docker-compose.yml`) |
| `REAL_IP_HEADER` | unset. Set to `cf-connecting-ip` when Cloudflare's proxy is on |
| `STATS_FILE` | unset (counters kept in memory only) |

Frontend: `API_URL` (rewrite target used in local dev, fixed at build time), `NEXT_PUBLIC_SITE_NAME` (card footer), `NEXT_PUBLIC_SITE_URL` (link previews).

## Deploy

See **[DEPLOY.md](DEPLOY.md)** for step-by-step instructions for leetwrapped.in on one small server.

```bash
cp .env.example .env            # set DOMAIN
docker compose up -d --build    # Caddy (HTTPS on 80/443) + Next.js + Rust API
```

Run **one** API instance. The cache, counters and rate limits are in memory. To scale out later, move them to Redis.

## Data notes

- Uses LeetCode's public, unofficial GraphQL endpoint (`leetcode.com/graphql`). It can change without notice: every query lives in `backend/src/leetcode.rs`.
- The calendar counts *submissions* per day (not only accepted). "Solved" is all-time accepted problems.
- "Top X%" comes from contest percentile. Users without contests show their global rank instead.
- Not affiliated with LeetCode.
