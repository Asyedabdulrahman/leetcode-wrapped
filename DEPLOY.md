# Deploying leetwrapped.in

Two ways to host it. Both need one small always-on server for the Rust API, because its cache, counters and LeetCode protections live in memory.

| | **A. Vercel + API server** (recommended for you) | **B. Everything on one server** |
|---|---|---|
| Website (Next.js) | Vercel | Your server |
| Rust API | Your server, at `api.leetwrapped.in` | Your server |
| Setup | `docker-compose.api.yml` | `docker-compose.yml` |
| Notes | Vercel's free Hobby plan is for non-commercial use only | Cheapest; one bill |

```
A:  Browser ──> leetwrapped.in (Vercel: pages)
       └──────> api.leetwrapped.in (your server: Caddy -> Rust API -> LeetCode)

B:  Browser ──> leetwrapped.in (your server: Caddy ─┬─ /api -> Rust API -> LeetCode
                                                      └─ pages -> Next.js)
```

---

## Step 1: rent a server (both options)

Pick a location near your users. For India:

| Provider | Region | Plan |
|---|---|---|
| DigitalOcean | Bangalore (BLR1) | Basic droplet, 1 GB (option A) / 2 GB (option B) |
| AWS Lightsail | Mumbai | 1 GB (A) / 2 GB (B) |
| Hetzner | Singapore | smallest plan |

OS: **Ubuntu 24.04**. Add your SSH key while creating it.

## Step 2: check that LeetCode answers this server

```powershell
ssh root@YOUR_SERVER_IP
```

```bash
curl -s -X POST https://leetcode.com/graphql \
  -H "Content-Type: application/json" -H "Referer: https://leetcode.com" \
  -d '{"query":"{ matchedUser(username:\"YOUR_LEETCODE_USERNAME\"){ username } }"}'
```

- ✅ `{"data":{"matchedUser":{"username":"..."}}}`: carry on.
- ❌ An HTML page or a 403: this provider's IPs are blocked. Delete the server and try another provider or region.

## Step 3: install Docker

```bash
curl -fsSL https://get.docker.com | sh
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable

# 1 GB servers only (option B needs memory to build the website):
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

## Step 4: get the code and settings

```bash
git clone https://github.com/Asyedabdulrahman/leetcode-wrapped.git
cd leetcode-wrapped
cp .env.example .env
nano .env        # put your real email in UPSTREAM_USER_AGENT, then Ctrl+O, Enter, Ctrl+X
```

---

## Option A: Vercel + API server

### A1. DNS

At your domain registrar (or Cloudflare, set to **DNS only / grey cloud** for now), add:

| Type | Name | Value |
|---|---|---|
| A | `api` | YOUR_SERVER_IP |

(Vercel tells you the records for `leetwrapped.in` itself in step A3.)

### A2. Start the API on the server

```bash
docker compose -f docker-compose.api.yml up -d --build    # first build ~3–5 min
curl https://api.leetwrapped.in/api/health                # {"ok":true,...}
```

### A3. Deploy the website on Vercel

1. https://vercel.com → **Add New → Project** → import `Asyedabdulrahman/leetcode-wrapped`.
2. **Root Directory:** `frontend` (important). The framework is detected as Next.js.
3. **Environment Variables:**

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_API_URL` | `https://api.leetwrapped.in` |
   | `NEXT_PUBLIC_SITE_NAME` | `leetwrapped.in` |
   | `NEXT_PUBLIC_SITE_URL` | `https://leetwrapped.in` |

4. Click **Deploy**.
5. **Settings → Domains**: add `leetwrapped.in` and `www.leetwrapped.in`, then create the DNS records Vercel shows you at your registrar.

To test a Vercel preview URL (`something.vercel.app`) before the domain works, add it on the server and restart:

```bash
sed -i 's|^ALLOWED_ORIGINS=.*|ALLOWED_ORIGINS=https://leetwrapped.in,https://www.leetwrapped.in,https://YOUR-PROJECT.vercel.app|' .env
docker compose -f docker-compose.api.yml up -d
```

Every `git push` to GitHub redeploys the website automatically. The API updates with the commands in "Updating" below.

---

## Option B: everything on one server

DNS: `A @ → YOUR_SERVER_IP` and `A www → YOUR_SERVER_IP` (grey cloud at first if you use Cloudflare).

```bash
docker compose up -d --build     # first build ~5–10 min
```

Open https://leetwrapped.in.

---

## Cloudflare protection (optional, either option)

Once HTTPS works:

1. In Cloudflare DNS, switch the records that point to **your server** to **Proxied (orange cloud)**. Leave Vercel's records alone.
2. **SSL/TLS → Overview**: set **Full (strict)**.
3. On the server:
   ```bash
   sed -i 's/^REAL_IP_HEADER=.*/REAL_IP_HEADER=cf-connecting-ip/' .env
   docker compose -f docker-compose.api.yml up -d     # option B: docker compose up -d
   ```

## Updating the API

```bash
cd ~/leetcode-wrapped
git pull
docker compose -f docker-compose.api.yml up -d --build   # option B: docker compose up -d --build
```

Restarts keep the profile cache and counters, which are saved in a Docker volume.

## Watching for LeetCode blocks

```bash
curl -s https://api.leetwrapped.in/api/health     # option B: https://leetwrapped.in/api/health
docker compose -f docker-compose.api.yml logs api | grep -E "cooling down|rotating"
```

`"upstream":{"state":"ok"}` is healthy. `"degraded"` means some exits are resting. `"paused"` means every exit recently got a 429, a 403 or a challenge page. While paused, the API:
- stops calling LeetCode until the first exit's rest ends (429: 5 min, block: 30 min, doubling on repeat),
- keeps serving every profile it has seen in the last 7 days,
- shows new visitors "LeetCode is limiting requests right now. Please try again in a few minutes."

If it pauses often, lower `MAX_UPSTREAM_CONCURRENCY` to 2 in `.env` and restart. To add proxies, see [PROXIES.md](PROXIES.md).

## Troubleshooting

| Symptom | Fix |
|---|---|
| No padlock / certificate error | `docker compose ... logs caddy`. DNS isn't pointing at the server yet, or Cloudflare is orange before the first certificate. Switch it to grey and restart caddy. |
| Website loads, every lookup says "Can't reach the server" | Check `NEXT_PUBLIC_API_URL` on Vercel (redeploy after changing it), and that `ALLOWED_ORIGINS` contains the exact site address. |
| "LeetCode is limiting requests…" | See "Watching for LeetCode blocks". |
| Build killed / out of memory | Add swap (step 3). |

## Settings reference (`.env`)

| Setting | Default | What it does |
|---|---|---|
| `MAX_UPSTREAM_CONCURRENCY` | 4 | Parallel requests to LeetCode |
| `MIN_UPSTREAM_INTERVAL_MS` | 250 | Minimum gap between LeetCode requests (≤ 4 a second) |
| `CACHE_TTL_SECS` | 86400 (24h) | How long a profile counts as fresh |
| `STALE_TTL_SECS` | 604800 (7 days) | How long last-known data is kept as a fallback |
| `PROXY_URLS` / `PROXY_FILE` | none | Proxies to rotate through (see PROXIES.md) |
| `RATE_LIMIT_COOLDOWN_SECS` / `BLOCK_COOLDOWN_SECS` / `MAX_COOLDOWN_SECS` | 300 / 1800 / 21600 | Rest for an exit after a 429 / a block (doubles on repeat, up to the max) |
| `UPSTREAM_MAX_ATTEMPTS` | 4 | Exits tried per request |
| `QUEUE_WAIT_SECS` | 15 | Max wait for a free LeetCode slot before "busy" |
| `RATE_LIMIT_PER_MIN` | 30 | Requests per visitor per minute |
| `UPSTREAM_USER_AGENT` | `leetwrapped.in (+https://leetwrapped.in)` | How the API identifies itself to LeetCode |
