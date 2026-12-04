# LeetCode Wrapped: architecture

How the system is built, how a request flows through it, and how it avoids getting blocked by LeetCode.

## 1. The big picture

```mermaid
flowchart LR
    U[Visitor's browser] -->|pages| V[Vercel<br/>Next.js website]
    U -->|"api.leetwrapped.in/api/*"| C[Caddy<br/>HTTPS]
    C --> A[Rust API<br/>axum + tokio]
    A <--> F[(Fresh cache<br/>24h)]
    A <--> S[(Last-known cache<br/>7 days)]
    A -->|"max 4 at a time,<br/>≥250 ms apart,<br/>pauses if blocked"| L[LeetCode<br/>GraphQL API]
    A --> D[(Disk: cache.json,<br/>stats.json)]
```

The website and the API are separate:

| Part | Runs on | Tech | Job |
|---|---|---|---|
| **Website** | Vercel (or the same server, option B in DEPLOY.md) | Next.js 15, React 19, Tailwind 4, Framer Motion, html-to-image | Landing page, story slides, 4 card styles, PNG export, sharing, head-to-head. All data is fetched **from the browser**, so the website itself does almost no server work |
| **Caddy** | Your server | Caddy 2 | HTTPS certificate for `api.leetwrapped.in`, forwards to the API |
| **API** | Your server | Rust: axum, tokio, reqwest, moka, chrono | Validates input, talks to LeetCode safely, computes stats, caches, rate-limits, counts visitors |
| **Storage** | Your server (Docker volume) | JSON files, no database | Profile cache and counters, saved so restarts lose nothing |

## 2. What happens when someone types a username

```mermaid
sequenceDiagram
    actor User
    participant B as Browser
    participant API as Rust API
    participant Fresh as Fresh cache (24h)
    participant Stale as Last-known (7d)
    participant LC as LeetCode

    User->>B: types "alice", clicks Unwrap
    B->>API: GET /api/wrapped/alice
    API->>API: visitor over 30/min? valid name and year?
    API->>Fresh: alice:2026 fetched in the last 24h?
    alt yes (most requests)
        Fresh-->>API: summary, instantly
    else no
        API->>API: LeetCode paused (recent block)? → skip to fallback
        API->>API: wait for 1 of 4 slots (max 15s), keep ≥250ms gap
        API->>LC: one GraphQL query
        alt JSON answer
            LC-->>API: raw data
            API->>API: compute stats
            API->>Fresh: store
            API->>Stale: store
        else 403 / 429 / challenge page
            API->>API: rest that exit (429: 5 min, block: 30 min, doubling), retry on the next exit
        end
        opt the fetch failed
            API->>Stale: have alice from the last 7 days?
            Stale-->>API: yes → serve it (user doesn't see an error)
        end
    end
    API-->>B: summary, or "busy" / "paused" message
    B->>User: story → card picker → PNG / share
```

- **One LeetCode request per user per 24 hours.** 100 people opening `/u/alice` at once share a single request.
- **Unknown usernames** are remembered for 10 minutes.
- **The PNG card is made in the visitor's browser**, never on the server.

## 3. How it avoids getting blocked (and what happens if it is)

All requests come from **one server IP**, and LeetCode's API is unofficial, with no published quota. LeetCode protects it with Cloudflare, which blocks IPs that look like aggressive scrapers. The design keeps traffic small, steady and identifiable, and degrades gracefully if LeetCode pushes back.

**Keeping traffic low:**

| Measure | Effect |
|---|---|
| 24h fresh cache | Each person costs at most **one** LeetCode request a day, however many times they and their friends open the page |
| Cache saved to disk | Restarts and deploys don't refetch everyone |
| Request sharing | Simultaneous views of the same profile become one request |
| 4 parallel requests max | Never a burst. Enough for roughly 150–400 new profiles a minute |
| ≥ 250 ms between requests | At most 4 new requests a second: steady, like a normal client |
| Honest User-Agent | `leetwrapped.in (+https://leetwrapped.in; contact: …)`, so LeetCode can see who you are and contact you instead of just blocking |

For 2,000 users a day that's about 2,000 LeetCode requests a day in total, roughly one every 40 seconds on average.

**When LeetCode pushes back** (proxy pool, `backend/src/proxy.rs`, details in [PROXIES.md](PROXIES.md)):

Every LeetCode request goes out through an **exit**: one of your configured proxies, or the server's own connection (`direct`, the default when no proxies are set). Each exit's health is tracked separately.

| LeetCode answers | The API does |
|---|---|
| 429 | Rests that exit 5 min (or `Retry-After` if longer), doubling on repeat; retries on the next exit |
| 403 / 407 / challenge or captcha page | Rests that exit 30 min, doubling on repeat; retries on the next exit |
| Timeouts / resets / 5xx | Retries on the next exit with backoff; rests the exit 60 s after 3 in a row |
| Other 4xx | No retry: the request itself is wrong |

Retries wait about 0.5s, 1s, 2s… (randomised) and try up to 4 exits. When **every** exit is resting:
- Everyone seen in the last 7 days still gets their wrapped (from the last-known cache).
- New visitors see "LeetCode is limiting requests right now. Please try again in a few minutes."
- `/api/health` shows `"upstream":{"state":"paused", ...}` with each exit's status, and the log shows warnings.

Rotating proxies is optional and breaks LeetCode's terms of service; see the note in PROXIES.md. The global limits (4 in flight, ≥250 ms apart) hold however many proxies you add, so rotation never raises the load on LeetCode.

## 4. All the protection layers

| Layer | Protects against | Setting |
|---|---|---|
| Cloudflare (optional) | Floods, bots, DDoS; hides the server IP | Cloudflare dashboard |
| Per-visitor limit | One person or script hammering the API | 30 requests/min (`RATE_LIMIT_PER_MIN`) |
| Input validation | Junk usernames and years | Usernames: letters, digits, `_ - .`, up to 40 chars; years 2015 to now |
| Fresh cache + request sharing | Repeat LeetCode calls | 24h (`CACHE_TTL_SECS`) |
| Last-known cache | Errors while LeetCode is down or blocking | 7 days (`STALE_TTL_SECS`) |
| Disk persistence | Cache loss on restart | `CACHE_FILE`, saved every 5 min and on shutdown |
| Not-found cache | Typos hitting LeetCode | 10 min |
| Slot limit + pacing | Bursts that trigger blocks | 4 slots, 250 ms gap |
| Queue timeout | Minute-long hangs in a spike | 15s, then "busy"; the browser retries 3× |
| Proxy pool with per-exit cooldowns | Hammering a blocked/limited IP; one bad exit failing a request | 429: 5 min, block: 30 min, doubling to 6 h; up to 4 exits per request |
| Defensive parsing | LeetCode changing fields | Missing fields → empty values, never a crash |
| Memory caps | A container starving the server | API 256 MB |

**Real visitor IP:** Caddy records the visitor's IP in `X-Forwarded-For` and the API reads it (`TRUST_PROXY=1`). Behind Cloudflare it reads `CF-Connecting-IP` instead (`REAL_IP_HEADER`). On Vercel the browser calls `api.leetwrapped.in` directly, so the API always sees real visitors, not Vercel.

## 5. Why no database

| Data | Where | Why that's enough |
|---|---|---|
| Profile summaries | RAM + `cache.json` | About 7 KB each. 5,000 users ≈ 35 MB. Saved atomically every 5 min |
| Counters + recent avatars | RAM + `stats.json` | A few KB. Saved every 60s |

Add Redis only if you run more than one API server. Add Postgres only for accounts, history or leaderboards.

## 6. Code map

```
backend/src/
  main.rs       Routes, request flow (fresh → fetch → last-known fallback), per-IP limit,
                visitor IP, startup (load cache) and shutdown (save cache + stats)
  leetcode.rs   GraphQL query, response types, global slots and pacing
  proxy.rs      Rotating proxy pool: block detection, per-exit cooldowns, backoff, retries
  store.rs      Fresh (24h) + last-known (7d) caches, expiry by real age, disk save/load
  compute.rs    Raw data → year stats: streak, best month/day, heatmap, languages,
                topics, contest summary, power level
  stats.rs      "Unwrapping now", total wrapped, recent avatars, per-IP limiter
  mock.rs       Fake profiles (MOCK_MODE=1)
  config.rs     All settings from environment variables
  error.rs      Errors → HTTP status, friendly message, Retry-After

frontend/src/
  app/page.tsx              Landing page
  app/u/[username]/page.tsx Someone's wrapped
  app/vs/[a]/[b]/page.tsx   Head to head
  app/demo/page.tsx         Demo with a fictional profile
  components/WrappedView    Loading → busy auto-retry → error / story → card
  components/StoryViewer    Full-screen story slides
  components/CardStudio     Style picker, PNG export, share buttons
  components/cards/*        OG, Poster, Headline, Bento (360×640, exported at 3×)
  lib/api.ts                API calls (NEXT_PUBLIC_API_URL or same-site /api)

docker-compose.api.yml + Caddyfile.api   API server for the Vercel setup
docker-compose.yml + Caddyfile           Everything on one server
.env.example                             All settings
DEPLOY.md                                Step-by-step guide
```

## 7. API endpoints

| Endpoint | Returns |
|---|---|
| `GET /api/wrapped/:username?year=` | One user's summary |
| `GET /api/compare/:a/:b?year=` | Two summaries, fetched in parallel |
| `GET /api/stats` | `activeNow`, `totalWrapped`, `recent` |
| `GET /api/health` | `ok`, cache sizes, and LeetCode status (`ok` / `paused`, seconds left, block count, last reason) |

| Status | `error` code | Meaning | Browser does |
|---|---|---|---|
| 400 | `bad_request` | Invalid username/year | Shows message |
| 404 | `not_found` | No such LeetCode user | "Who?" page |
| 429 | `rate_limited` | Visitor sent more than 30 requests/min (`Retry-After: 60`) | Shows message |
| 502 | `upstream` | LeetCode failed after retries, no last-known data | "Try again" button |
| 503 | `busy` | All slots taken for 15s (`Retry-After: 5`) | Retries after 5/10/15s |
| 503 | `paused` | LeetCode asked us to slow down (`Retry-After` = seconds left) | Shows message, no auto-retry |

## 8. What's built and how it was checked

| Item | Status |
|---|---|
| API: fetch, compute, caches, limits, compare, stats, mock mode | ✅ 13 unit tests pass |
| Proxy pool (rotation, cooldowns, backoff, redaction) | ✅ 7 unit tests + end-to-end with 4 fake proxies (429 / captcha / reset / healthy): rotated to the healthy one, correct cooldowns, `paused` when all refused, password never logged |
| Last-known fallback, disk cache | ✅ Unit tests + end-to-end against a fake LeetCode returning 429: cached user still served, new user told to wait, **zero** requests to LeetCode while paused, cache saved on shutdown |
| Load (mock data) | ✅ 5,000 distinct users in 0.46s; 20,000 cached requests in 0.74s; ~34 MB RAM |
| Website: landing, story, 4 card styles, PNG 1080×1920, share, compare, demo | ✅ Checked in screenshots on mobile and desktop |
| Vercel mode (`NEXT_PUBLIC_API_URL`) | ✅ Builds; API address baked in |
| Docker / Caddy setups | ✅ Compose files validated; Caddy itself not yet run in testing |
| Real LeetCode data | ✅ Works from the owner's PC; production server check is DEPLOY.md step 2 |

## 9. Known limits

- LeetCode's API can change without notice. All queries are in `backend/src/leetcode.rs`.
- The calendar counts **submissions**, not only accepted solutions. "Solved" is all-time.
- "Top X%" needs contest history; others show their global rank.
- Run **one** API server: the caches and limits are in its memory.
