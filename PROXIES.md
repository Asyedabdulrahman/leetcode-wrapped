# Rotating proxy pool

Every request the API makes to LeetCode goes through a pool of **exits**: your proxies, and optionally the server's own connection (`direct`). When an exit is rate-limited or blocked, the request moves to the next one, and the bad exit rests for a while.

Code: [`backend/src/proxy.rs`](backend/src/proxy.rs). Connected to LeetCode in [`backend/src/leetcode.rs`](backend/src/leetcode.rs).

> **Before you turn this on:** rotating IPs to get around LeetCode's blocking breaks their terms of service. If they notice, they can block whole proxy networks or ask your host to take the site down. Caching and pacing (on by default) are the first line of defence. The pool does **not** raise your total request rate (the global limits below still apply), and it never tries to solve captchas.

## How a request flows

```mermaid
flowchart TD
    R[Request for a profile] --> G{Any exit usable?}
    G -- no --> P[503 'paused' + serve last-known data]
    G -- yes --> S[Global limits:<br/>max 4 in flight, ≥250 ms apart]
    S --> X[Pick next exit, round-robin,<br/>skipping cooling + already tried]
    X --> Q[Send via that exit]
    Q --> C{Classify answer}
    C -- "2xx JSON" --> OK[Success: reset exit's strikes]
    C -- "400/404…" --> F[Fail; no retry, no penalty]
    C -- "429" --> RL[Cool exit: 5 min × 2^strikes<br/>or Retry-After if longer]
    C -- "403 / 407 / challenge page" --> BL[Cool exit: 30 min × 2^strikes]
    C -- "timeout / reset / 5xx" --> TR[Count; cool 60 s after 3 in a row]
    RL & BL & TR --> B{Attempts left?}
    B -- yes --> W[Backoff 0.5s, 1s, 2s… + jitter] --> X
    B -- no --> E[502, or 503 'paused' if all exits now cooling]
```

## What counts as a block

| Answer | Classified as | Exit rests for |
|---|---|---|
| `2xx` with JSON | OK | — (strikes reset) |
| `429 Too Many Requests` | Rate limited | `RATE_LIMIT_COOLDOWN_SECS` × 2^(strikes−1), or `Retry-After` if longer |
| `403`, or a `2xx`/`5xx` page containing *Just a moment*, *cf-chl*, *captcha*, *Attention Required*… | Blocked | `BLOCK_COOLDOWN_SECS` × 2^(strikes−1) |
| `407 Proxy Authentication Required` | Blocked (wrong proxy password) | same as blocked |
| `2xx` that isn't JSON | Blocked | same as blocked |
| Timeout, connection refused/reset, `5xx` | Transient | `TRANSIENT_COOLDOWN_SECS` after `TRANSIENT_THRESHOLD` in a row |
| Other `4xx` | The request's fault | none; no retry |

All cooldowns are capped at `MAX_COOLDOWN_SECS`.

## Configuration

All in the server's `.env`. Docker passes every setting to the API.

```bash
# Proxies, comma-separated. Supported: http, https, socks5, socks5h (socks5h resolves DNS at the proxy)
PROXY_URLS=http://user:pass@203.0.113.10:8080,http://user:pass@203.0.113.11:8080,socks5h://user:pass@203.0.113.12:1080

# …or one per line in a file (lines starting with # are ignored). Both can be used together.
# In Docker, put the file in the repo folder and mount it, see below.
PROXY_FILE=/run/secrets/proxies.txt

# Also use the server's own IP as one exit. Default: only when no proxies are configured.
PROXY_INCLUDE_DIRECT=false

UPSTREAM_MAX_ATTEMPTS=4          # exits tried per request
BACKOFF_BASE_MS=500              # retry waits: ~0.5s, 1s, 2s, 4s… (randomised ±50%)
BACKOFF_MAX_MS=8000
RATE_LIMIT_COOLDOWN_SECS=300     # after a 429
BLOCK_COOLDOWN_SECS=1800         # after a 403 / captcha page
TRANSIENT_COOLDOWN_SECS=60       # after repeated timeouts/resets
TRANSIENT_THRESHOLD=3
MAX_COOLDOWN_SECS=21600          # cap for any cooldown (6 h)

# Global limits: these hold however many proxies you add
MAX_UPSTREAM_CONCURRENCY=4
MIN_UPSTREAM_INTERVAL_MS=250
```

### Common setups

**No proxies (default).** The pool has one exit, `direct`. A 429 or block pauses LeetCode calls, cached profiles keep being served, and calls resume when the cooldown ends.

**A rotating "gateway" from a proxy provider.** Many providers give one address that changes IP on every connection. Add it once. Its cooldowns are shared, which is fine because the provider rotates behind it:
```bash
PROXY_URLS=http://USERNAME:PASSWORD@gateway.provider.example:7777
```

**A list of static proxies.** Each IP gets its own health tracking:
```bash
PROXY_URLS=http://u:p@1.1.1.1:8080,http://u:p@2.2.2.2:8080,http://u:p@3.3.3.3:8080
```

**Proxies plus your own IP as a backup:**
```bash
PROXY_URLS=...
PROXY_INCLUDE_DIRECT=true
```

**Proxy list in a file (Docker).** Create `proxies.txt` next to `docker-compose.api.yml` (it's in `.gitignore`), then add to the `api` service:
```yaml
    volumes:
      - api-data:/data
      - ./proxies.txt:/run/secrets/proxies.txt:ro
```
and set `PROXY_FILE=/run/secrets/proxies.txt`.

After changing `.env`: `docker compose -f docker-compose.api.yml up -d`.

## Watching it

```bash
curl -s https://api.leetwrapped.in/api/health | python3 -m json.tool
```

```json
"upstream": {
  "state": "degraded",            // ok | degraded (some cooling) | paused (all cooling)
  "available": 2, "total": 4,
  "exits": [
    { "exit": "http://203.0.113.10:8080", "state": "cooling", "cooldownSecs": 299,
      "strikes": 1, "successes": 812, "failures": 3, "lastError": "rate limited (429)" },
    { "exit": "http://203.0.113.11:8080", "state": "ok", "cooldownSecs": null,
      "strikes": 0, "successes": 790, "failures": 1, "lastError": null }
  ]
}
```

Passwords are never shown: exits are labelled `scheme://host:port`, and error messages are scrubbed. Logs:

```bash
docker compose -f docker-compose.api.yml logs api | grep -E "cooling down|rotating|healthy again"
```

## Using the pool in code

`ProxyPool` is independent of LeetCode. Give it a closure that builds the request, and it handles exit selection, classification, cooldowns and retries:

```rust
use crate::proxy::{PoolConfig, PoolError, ProxyPool};
use std::time::Duration;

let pool = ProxyPool::new(PoolConfig {
    proxies: vec![
        "http://user:pass@203.0.113.10:8080".into(),
        "socks5h://user:pass@203.0.113.12:1080".into(),
    ],
    include_direct: false,
    max_attempts: 4,
    rate_limit_cooldown: Duration::from_secs(300),
    ..PoolConfig::default()
})?;

let body = serde_json::json!({ "query": "{ matchedUser(username: \"alice\") { username } }" });

match pool
    .execute(|client| {
        client
            .post("https://leetcode.com/graphql")
            .header("Referer", "https://leetcode.com")
            .json(&body)
    })
    .await
{
    Ok(resp) => {
        // resp.status, resp.via (exit label), resp.attempts, resp.body (raw bytes)
        let data: serde_json::Value = serde_json::from_slice(&resp.body)?;
    }
    Err(PoolError::AllCoolingDown(secs)) => { /* every exit resting: serve cache, retry in `secs` */ }
    Err(PoolError::Exhausted { attempts, last }) => { /* all attempts failed; `last` = final reason */ }
    Err(PoolError::Fatal(reason)) => { /* e.g. HTTP 400: the request itself is wrong */ }
}

// For a dashboard / health check (no credentials):
let health: serde_json::Value = pool.status();
```

The closure is called once per attempt with that exit's `reqwest::Client`, so the same request can be rebuilt for each retry.

## Tests

`cargo test proxy` covers classification (429, 403, 407, challenge pages, 5xx, 4xx), credential redaction, round-robin rotation, escalating and capped cooldowns, `Retry-After`, transient thresholds, backoff ranges and fallback to `direct`.

It was also checked end to end against four fake proxies, one rate-limited, one serving a captcha page, one dropping connections and one healthy:
- the request succeeded on the healthy proxy in 0.3s, and each bad proxy got the right cooldown;
- when all four refused, the API answered `503 paused` with `Retry-After`, and still served cached profiles;
- the proxy password reached the proxy (`Proxy-Authorization`) but never appeared in logs or `/api/health`.
