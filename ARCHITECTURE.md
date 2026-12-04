# LeetCode Wrapped: architecture

How the system is built, how a request flows through it, and why the limits are set where they are.

## 1. The big picture

```mermaid
flowchart LR
    U[Visitor's browser] -->|HTTPS| CF[Cloudflare<br/>optional: DDoS shield, DNS]
    CF --> C[Caddy<br/>HTTPS certificate,<br/>routing]
    C -->|"/ , /u/... , /vs/..."| W[Next.js<br/>pages + JS]
    C -->|"/api/*"| A[Rust API<br/>axum + tokio]
    A <--> M[(In-memory cache<br/>moka, 6h)]
    A -->|max 8 at a time| L[LeetCode<br/>GraphQL API]
    A --> S[(stats.json<br/>counters)]
```

Everything runs on **one server**, as three Docker containers (Caddy, Next.js and the Rust API), started with `docker compose up`.

| Part | Tech | Job |
|---|---|---|
| **Caddy** | Caddy 2 | Gets and renews the HTTPS certificate for leetwrapped.in, sends `/api/*` to the Rust API and everything else to Next.js, adds security headers |
| **Frontend** | Next.js 15, React 19, Tailwind 4, Framer Motion, html-to-image | Landing page, story slides, the 4 card styles, PNG export, sharing, head-to-head page. Data is fetched **in the browser**, so the Next.js server does almost no work |
| **Backend** | Rust: axum (web), tokio (async), reqwest (HTTP client), moka (cache), chrono | Validates input, fetches from LeetCode, computes all stats, caches, rate-limits, counts visitors |
| **Storage** | None (no database) | Cache in RAM; counters saved to a small JSON file in a Docker volume |

## 2. What happens when someone types a username

```mermaid
sequenceDiagram
    actor User
    participant B as Browser (Next.js page)
    participant API as Rust API
    participant Cache as Cache (RAM)
    participant LC as LeetCode

    User->>B: types "alice", clicks Unwrap
    B->>B: check the username format, go to /u/alice
    B->>API: GET /api/wrapped/alice
    API->>API: per-IP limit (30/min)? valid name? valid year?
    API->>Cache: have "alice:2026"?
    alt cached (most requests)
        Cache-->>API: summary (microseconds)
    else not cached
        API->>API: wait for one of 8 LeetCode slots (max 15s)
        alt slot free
            API->>LC: one GraphQL query (profile, calendar, languages, topics, contests)
            LC-->>API: raw data
            API->>API: compute stats (streak, best month, heatmap, power level…)
            API->>Cache: store for 6 hours
        else all slots busy for 15s
            API-->>B: 503 "busy" → browser waits 5/10/15s and retries
        end
    end
    API-->>B: JSON summary
    B->>User: story slides → card picker → Download PNG / Share
```

Key points:
- **One LeetCode request per user per 6 hours.** If 100 people open `/u/alice` at the same moment, they all wait on the *same* single request (moka's `try_get_with`), so LeetCode sees one.
- **Unknown usernames** are remembered for 10 minutes, so typos don't hit LeetCode again.
- **The PNG card is made in the browser** (html-to-image, 1080×1920). The server never renders images, which keeps it cheap.

## 3. Why limit requests to LeetCode (8 at a time)

This is the most important design decision.

**What the limit is:** at most 8 requests from *your server to LeetCode* in flight at the same moment. It is **not** a limit on users. Anyone whose profile is already cached (repeat visits, shared links, the compare page for known users) is served straight from RAM, with no limit, at more than 20,000 requests a second.

**Why limit at all?**
1. **LeetCode's API is unofficial.** It exists for their own website, not for us. There is no published quota, and no promise that it won't change.
2. **Every request comes from one IP: your server.** To LeetCode, your whole user base looks like one very busy client. LeetCode sits behind Cloudflare, which blocks IPs that send too many requests too quickly. If your server's IP is blocked, **the whole site stops working for everyone**.
3. **Steady beats bursty.** A small fixed number of parallel requests looks like a normal client. 500 at once looks like an attack.

**How much traffic does 8 handle?** One LeetCode request takes about 0.5–1.5 s. With 8 slots that's roughly **5–15 new profiles a second, or 300–900 a minute**. For about 2,000 users over a day, the slots are almost always empty. Even 2,000 users arriving in the same hour is about 33 a minute, far below capacity.

**What happens in a spike?** Requests queue for a free slot. If one waits more than **15 seconds**, the API answers "busy" (HTTP 503) instead of hanging. The browser shows "Lots of people are unwrapping right now. Hang tight…" and retries after 5, 10 and 15 seconds. Nobody waits minutes with no feedback.

**Why 8 and not 4 or 50?** 4 was a very cautious first value. 8 is still gentle but doubles throughput. You can change it in `.env` (`MAX_UPSTREAM_CONCURRENCY`) without touching code. Raise it slowly (for example to 12), and watch `docker compose logs api` for upstream errors. Those are the sign LeetCode is pushing back.

## 4. Layers of protection

| Layer | Protects against | Setting |
|---|---|---|
| Cloudflare (optional) | Floods, bots, DDoS; hides the server IP | Cloudflare dashboard |
| Per-IP limit | One person or script hammering the API | 30 requests/min (`RATE_LIMIT_PER_MIN`) |
| Input validation | Junk or malicious usernames and years | Usernames: letters, digits, `_ - .`, up to 40 characters; years 2015 to now |
| Cache + request sharing | Repeated LeetCode calls | 6h (`CACHE_TTL_SECS`), up to 50,000 profiles |
| Not-found cache | Typos hitting LeetCode | 10 min |
| LeetCode slot limit | Getting the server IP blocked | 8 (`MAX_UPSTREAM_CONCURRENCY`) |
| Queue timeout + retry | Minute-long hangs in a spike | 15s (`QUEUE_WAIT_SECS`) |
| Retries with backoff | LeetCode hiccups (timeouts, 429, 5xx) | 3 tries; 10s timeout each |
| Defensive parsing | LeetCode changing or omitting fields | Missing fields → empty values, never a crash |
| Memory caps | One container starving the server | API 256 MB, web 512 MB |
| Graceful shutdown | Losing counters on restart | Saved every 60s and on stop |

**Real visitor IP:** behind Caddy, every request would otherwise look like it came from Caddy, and all visitors would share one 30/min limit. With `TRUST_PROXY=1` the API reads the IP Caddy records in `X-Forwarded-For`. Behind Cloudflare it reads `CF-Connecting-IP` (`REAL_IP_HEADER`).

## 5. Why no database

| Data | Where it lives | Why that's enough |
|---|---|---|
| Profile summaries | RAM (moka cache) | About 7 KB each. 5,000 users ≈ 34 MB, measured. Losing them on restart just means refetching |
| Counters + recent avatars | `stats.json` in a Docker volume | A few KB, written atomically every 60s |

Add **Redis** only if you run more than one API server (they'd need a shared cache and limits) or want the cache to survive restarts. Add **Postgres** only for features like accounts, history or leaderboards.

## 6. Code map

```
backend/src/
  main.rs       Routes, cache lookup, per-IP limit, client IP, startup/shutdown
  leetcode.rs   GraphQL query, response types, slot limit, retries, busy timeout
  compute.rs    Raw data → year stats: streak, best month/day, heatmap levels,
                languages %, topics, contest summary, power level
  stats.rs      "Unwrapping now", total wrapped, recent avatars, per-IP limiter
  mock.rs       Deterministic fake profiles (MOCK_MODE=1)
  config.rs     All settings from environment variables
  error.rs      Error → HTTP status + friendly message (+ Retry-After)

frontend/src/
  app/page.tsx              Landing page
  app/u/[username]/page.tsx Someone's wrapped
  app/vs/[a]/[b]/page.tsx   Head to head
  app/demo/page.tsx         Demo with a fictional profile
  components/StoryViewer    The full-screen story slides
  components/CardStudio     Style picker, PNG export, share buttons
  components/cards/*        OG, Poster, Headline, Bento (360×640, exported at 3×)
  components/WrappedView    Loading / busy-retry / error / story / card flow
  lib/api.ts                Typed API calls
  lib/demo.ts               Fictional gallery profiles

Caddyfile, docker-compose.yml, .env.example   Production setup
DEPLOY.md                                     Step-by-step server guide
```

## 7. API endpoints

| Endpoint | Returns |
|---|---|
| `GET /api/wrapped/:username?year=` | The full summary for one user |
| `GET /api/compare/:a/:b?year=` | Two summaries, fetched in parallel |
| `GET /api/stats` | `activeNow`, `totalWrapped`, `recent` (for the landing page) |
| `GET /api/health` | Liveness check |

| Status | Meaning |
|---|---|
| 400 | Invalid username or year |
| 404 | No such LeetCode user |
| 429 | This visitor sent more than 30 requests in a minute (`Retry-After: 60`) |
| 502 | LeetCode failed after retries |
| 503 | All LeetCode slots busy for 15s (`Retry-After: 5`); the browser retries automatically |

## 8. What has been built and checked

| Item | Status |
|---|---|
| Rust API: fetch, compute, cache, limits, compare, stats, mock mode | ✅ Done; 11 unit tests pass |
| Load test (mock data): 5,000 distinct users | ✅ 0.46 s; 20,000 cached requests in 0.74 s; ~34 MB RAM |
| Landing page, story, 4 card styles, PNG 1080×1920, sharing, compare, demo | ✅ Done; screenshots checked on mobile and desktop |
| Busy timeout + automatic browser retry | ✅ Done |
| Real-IP handling behind Caddy / Cloudflare | ✅ Done; unit tested |
| Production setup: Caddy HTTPS, compose, `.env`, DEPLOY.md | ✅ Written; compose file validated (Caddy not run in testing) |
| Real LeetCode data | ✅ Works on the owner's PC; not yet checked from the production server (DEPLOY.md step 2) |

## 9. Known limits and ideas for later

- LeetCode's API can change without notice. All queries are in `backend/src/leetcode.rs`.
- The calendar counts **submissions**, not only accepted solutions. "Solved" is all-time.
- "Top X%" needs contest history. Users without contests show their global rank instead.
- Ideas: a server-rendered link preview image per user (`/api/og/:username`), a choice of year on the landing page beyond the previous year, and Redis if the site ever needs more than one server.
