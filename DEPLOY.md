# Deploying leetwrapped.in

Total time: about 30–45 minutes. Cost: about $6–12 a month for the server, plus the domain.

```
Visitor ──HTTPS──> Caddy (:443, automatic certificate)
                     ├── /api/*  -> Rust API   (cache, limits, LeetCode)
                     └── /*      -> Next.js    (pages)
```

## 1. Rent a server

Pick a location near your users. For India:

| Provider | Region | Plan |
|---|---|---|
| DigitalOcean | Bangalore (BLR1) | Basic droplet, **2 GB RAM** |
| AWS Lightsail | Mumbai | **2 GB** plan |
| Hetzner | Singapore | CPX11 / 2 GB |

- OS: **Ubuntu 24.04**
- 2 GB RAM is recommended, because building the website needs about 1.5 GB. A 1 GB server works if you add swap (step 3).
- Add your SSH key while creating it, or note the root password.

## 2. Check that LeetCode allows requests from this server

Connect to the server from PowerShell, using the IP from your provider's dashboard:

```powershell
ssh root@YOUR_SERVER_IP
```

Then, on the server:

```bash
curl -s -X POST https://leetcode.com/graphql \
  -H "Content-Type: application/json" -H "Referer: https://leetcode.com" \
  -d '{"query":"{ matchedUser(username:\"YOUR_LEETCODE_USERNAME\"){ username } }"}'
```

- ✅ `{"data":{"matchedUser":{"username":"..."}}}`: good, carry on.
- ❌ An HTML page or a 403: LeetCode is blocking this provider's IP range. Delete the server and try another provider or region before going further.

## 3. Install Docker (and swap on 1 GB servers)

```bash
curl -fsSL https://get.docker.com | sh

# Firewall: SSH + web only
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable

# Only if the server has 1 GB RAM:
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

## 4. Point the domain at the server

At your domain registrar (or at Cloudflare, if you moved the domain's DNS there), add:

| Type | Name | Value |
|---|---|---|
| A | `@` | YOUR_SERVER_IP |
| A | `www` | YOUR_SERVER_IP |

If you use Cloudflare, set both records to **DNS only (grey cloud)** for now. Caddy needs to reach the server directly the first time it gets the certificate.

Check that it's working (it can take 5–30 minutes):

```bash
ping leetwrapped.in     # should show YOUR_SERVER_IP
```

## 5. Start the site

```bash
git clone https://github.com/Asyedabdulrahman/leetcode-wrapped.git
cd leetcode-wrapped
cp .env.example .env          # DOMAIN=leetwrapped.in is already set
docker compose up -d --build  # first build: ~5–10 minutes
```

Open **https://leetwrapped.in**. The padlock should appear within a minute of the build finishing.

Useful commands:

```bash
docker compose ps                      # all three should be "running"
docker compose logs -f api             # API logs (Ctrl+C to stop watching)
docker compose logs caddy | tail -50   # certificate problems show here
```

## 6. Turn on Cloudflare protection (optional, recommended)

Once HTTPS works:

1. In Cloudflare **DNS**, switch both records to **Proxied (orange cloud)**.
2. **SSL/TLS → Overview**: set the mode to **Full (strict)**.
3. On the server, so rate limits use the real visitor IP instead of Cloudflare's:
   ```bash
   cd ~/leetcode-wrapped
   sed -i 's/^REAL_IP_HEADER=.*/REAL_IP_HEADER=cf-connecting-ip/' .env
   docker compose up -d
   ```

## Updating the site

After new code is pushed to GitHub:

```bash
cd ~/leetcode-wrapped
git pull
docker compose up -d --build
```

Restarting empties the profile cache. It refills from LeetCode as people visit. The "developers wrapped" counter is kept in a Docker volume and survives restarts.

## If something goes wrong

| Symptom | Fix |
|---|---|
| No padlock / certificate error | `docker compose logs caddy`. Usually DNS isn't pointing at the server yet, or Cloudflare is orange before the first certificate. Switch it to grey and run `docker compose restart caddy`. |
| Every username says "LeetCode is not responding" | LeetCode is blocking the server. Run the step 2 check again. |
| "Lots of people are unwrapping right now" | Normal during a spike. Requests retry automatically. If it happens constantly, raise `MAX_UPSTREAM_CONCURRENCY` in `.env` (for example to 12) and run `docker compose up -d`. Don't go much higher, or LeetCode may block you. |
| Build killed / out of memory | Add swap (step 3) or use a 2 GB server. |

## Load limits built in

| Protection | Default | Setting in `.env` / API |
|---|---|---|
| Profile cache | 6 hours | `CACHE_TTL_SECS` |
| Parallel LeetCode requests | 8 | `MAX_UPSTREAM_CONCURRENCY` |
| Max wait for a LeetCode slot, then "busy" (the browser retries up to 3×) | 15 s | `QUEUE_WAIT_SECS` |
| Requests per visitor per minute | 30 | `RATE_LIMIT_PER_MIN` |
| Memory caps | API 256 MB, web 512 MB | `docker-compose.yml` |
