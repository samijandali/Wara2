# Deploy Wara2 (Docker)

Run Wara2 in a Docker container on your own server, with Caddy in front for HTTPS.

## Prerequisites

- Docker with Docker Compose
- Your server reachable via SSH
- Caddy (or nginx) on the host for HTTPS. Phones only install the app, keep the screen awake and run offline over HTTPS.

Ports **3100 / 3101** are chosen so this can sit alongside Waity Landing (**3080 / 3081**), BitByte Labs (**3090 / 3091**) and keewi-site (**43180 / 43181**) on the same host.

---

## Two folders (each branch in its own folder)

| Folder (branch) | Compose file              | Container    | Data volume       | Port     |
|-----------------|---------------------------|--------------|-------------------|----------|
| UAT folder      | `docker-compose.uat.yml`  | `wara2-uat`  | `wara2-uat-data`  | **3100** |
| Main folder     | `docker-compose.main.yml` | `wara2-main` | `wara2-main-data` | **3101** |

**First time on the server:**

```bash
git clone git@github.com:<you>/wara2.git wara2-main
cd wara2-main
cp .env.example .env      # optional: set APP_PIN
./deploy.sh main
# → Main at http://localhost:3101
```

Repeat with the `uat` branch in a `wara2-uat` folder and `./deploy.sh uat` if you want a test copy.

[`deploy.sh`](deploy.sh) runs `git pull`, `docker compose … up -d --build`, waits up to 30 seconds for `/api/health` to answer (and prints the container logs if it doesn't), then prunes BuildKit cache older than 7 days (`168h`). Override the keep window with `DOCKER_BUILDER_PRUNE_UNTIL` (e.g. `72h`). Prune failures are ignored and must not fail the deploy.

The containers publish on `127.0.0.1` only, so the app is reachable from the server itself and through Caddy, not by raw IP. To hit it directly by IP while testing, change `"127.0.0.1:3101:8080"` to `"3101:8080"` in the compose file (and open the port in the Oracle security list).

**Useful commands (run from the matching folder):**

```bash
./deploy.sh main                                          # pull, build, start, health check, prune

docker compose -f docker-compose.main.yml logs -f web     # logs
docker compose -f docker-compose.main.yml down            # stop (data is kept in the volume)
docker compose -f docker-compose.main.yml restart web     # restart after editing .env
```

---

## HTTPS with Caddy

1. Point a domain or subdomain at the server (an `A` record to its public IP), e.g. `wara2.example.com`.
2. Add to `/etc/caddy/Caddyfile`:

   ```text
   wara2.example.com {
       encode zstd gzip
       reverse_proxy localhost:3101
   }

   # optional test copy
   uat.wara2.example.com {
       encode zstd gzip
       reverse_proxy localhost:3100
   }
   ```

3. `sudo systemctl reload caddy`. Caddy gets and renews the certificate on its own.

Live sync uses Server-Sent Events (`/api/events`). Caddy streams them without extra settings. With nginx instead, add to that `location`: `proxy_buffering off; proxy_read_timeout 1h; proxy_http_version 1.1;`.

**Oracle Cloud:** ports 80 and 443 have to be open in two places: the instance's VCN security list (ingress rules for TCP 80 and 443), and the instance's own firewall. Oracle's Ubuntu images ship with `iptables` rules that drop everything except SSH:

```bash
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

If your other sites already work over HTTPS on this server, this is done.

---

## PIN

By default anyone with the link can keep score. To lock it, set a PIN in `.env` next to `deploy.sh`:

```bash
APP_PIN=2580
```

then `./deploy.sh main` (or `docker compose -f docker-compose.main.yml up -d`). Each phone, laptop or TV asks for the PIN once and remembers it. The app page itself still loads without it; only the scores and stats need it.

---

## Data and backups

Everything lives in two JSON files in the container's `/data` folder, kept in the named volume (`wara2-main-data`):

- `state.json`: the game in progress, names and rules
- `archive.json`: every finished game, which the Hall of Shame is built from

Rebuilding or redeploying keeps the volume. `docker compose down -v` deletes it, so don't add `-v`.

**Back up:**

```bash
docker run --rm -v wara2-main-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/wara2-main-$(date +%F).tgz -C /data .
```

**Restore:**

```bash
docker compose -f docker-compose.main.yml stop web
docker run --rm -v wara2-main-data:/data -v "$PWD":/backup alpine \
  sh -c 'rm -f /data/*.json && tar xzf /backup/wara2-main-YYYY-MM-DD.tgz -C /data'
docker compose -f docker-compose.main.yml start web
```

Optional weekly backup with cron (`crontab -e`):

```bash
0 4 * * 0 docker run --rm -v wara2-main-data:/data -v /home/ubuntu/backups:/backup alpine tar czf /backup/wara2-main-$(date +\%F).tgz -C /data .
```

---

## Updating

Push to the branch, then on the server `./deploy.sh main` from the main folder. Open phones pick up the new version the next time the app is opened (the service worker always tries the network first).

## Environment variables

| Variable       | Default | What it does |
|----------------|---------|--------------|
| `APP_PIN`      | empty   | PIN for the API. Empty means no PIN. |
| `LOG_REQUESTS` | `0`     | `1` logs every request to the container output. |
| `PORT`         | `8080`  | Port inside the container. Leave it; change the host port in the compose file. |
| `DATA_DIR`     | `/data` | Where the JSON files go inside the container. |
