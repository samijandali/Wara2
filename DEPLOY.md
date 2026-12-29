# Deploy Wara2 (Docker)

Run Wara2 in a Docker container on your own server, with Caddy in front for HTTPS. The whole app sits behind one shared password.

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
cp .env.example .env
nano .env                 # set APP_PASSWORD (required) and SEED_PLAYERS (optional)
./deploy.sh main
# → Main at http://localhost:3101
```

Repeat with the `uat` branch in a `wara2-uat` folder and `./deploy.sh uat` if you want a test copy.

[`deploy.sh`](deploy.sh) stops with an error if `APP_PASSWORD` isn't set. Otherwise it runs `git pull`, `docker compose … up -d --build`, waits up to 30 seconds for `/api/health` to answer (and prints the container logs if it doesn't), then prunes BuildKit cache older than 7 days (`168h`). Override the keep window with `DOCKER_BUILDER_PRUNE_UNTIL` (e.g. `72h`). Prune failures are ignored and must not fail the deploy.

The containers publish ports 3100 and 3101 on the host, the same way the other apps on this server do, so a Caddy container can reach them. Keep those ports closed in the Oracle security list: only 80 and 443 need to be public, and Caddy forwards from there. Check the app is up from the server with `curl -s localhost:3101/api/health`.

**Useful commands (run from the matching folder):**

```bash
./deploy.sh main                                          # pull, build, start, health check, prune

docker compose -f docker-compose.main.yml logs -f web     # logs
docker compose -f docker-compose.main.yml down            # stop (data is kept in the volume)
docker compose -f docker-compose.main.yml restart web     # restart after editing .env
```

---

## HTTPS with Caddy

The app lives at **https://wara2.samijandali.com** (main), with an optional test copy at **https://wara2-uat.samijandali.com** (uat).

1. DNS: add an `A` record for `wara2` (and `wara2-uat` if you want the test copy) on `samijandali.com`, pointing at the server's public IP. If the domain is on Cloudflare, set the record to **DNS only** (grey cloud) so Caddy can get its certificate.
2. Add a block to your Caddyfile. **Caddy runs in Docker on this server** (`~/caddy`), so `localhost` inside Caddy is the Caddy container, not the server. Use the same upstream host your other blocks use (look at the bitbytelabs block: `grep -n reverse_proxy ~/caddy/Caddyfile`) and swap in port 3101. The example below assumes `host.docker.internal`; if your other blocks say something else, such as `172.17.0.1` or the server's private IP, use that.

   ```text
   wara2.samijandali.com {
       encode zstd gzip
       reverse_proxy host.docker.internal:3101
   }

   # optional test copy (uat branch)
   wara2-uat.samijandali.com {
       encode zstd gzip
       reverse_proxy host.docker.internal:3100
   }
   ```

3. Reload Caddy: `cd ~/caddy && docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile` (or `docker compose restart caddy`). Caddy gets and renews the certificate on its own once the DNS record resolves.

   Your other domains sit behind Cloudflare's proxy (orange cloud) with Cloudflare origin certificates. To do the same for this one, make the record proxied, create an origin certificate for `*.samijandali.com` in Cloudflare (SSL/TLS > Origin Server), put it next to the others, and add a `tls <cert> <key>` line to the block, like the other sites have.
4. Open https://wara2.samijandali.com: you should see the sign-in page.

Live sync uses Server-Sent Events (`/api/events`). Caddy streams them without extra settings. With nginx instead, add to that `location`: `proxy_buffering off; proxy_read_timeout 1h; proxy_http_version 1.1;`.

**Oracle Cloud:** two firewalls sit in front of the app.

- The instance's VCN security list: only TCP 22, 80 and 443 should be open to the internet. Leave 3100 and 3101 closed there.
- The server's own firewall. This server runs Oracle Linux, which uses `firewalld`. Caddy runs in Docker and reaches the app through the server's private IP (`10.0.0.22:3101`), so the app port has to be open in `firewalld`, the same as the other apps' ports:

  ```bash
  sudo firewall-cmd --list-ports                                   # see which app ports are already open
  sudo firewall-cmd --permanent --add-port=3101/tcp                # main
  sudo firewall-cmd --permanent --add-port=3100/tcp                # uat, if you run it
  sudo firewall-cmd --reload
  curl -s -m 3 http://10.0.0.22:3101/api/health                    # should print {"ok":true,...}
  ```

  If Caddy logs `dial tcp 10.0.0.22:3101: i/o timeout`, this step (or a container still bound to 127.0.0.1 from an old version) is the cause.

If your other sites already work over HTTPS on this server, this is done.

---

## Password

Everything, including the app page itself, needs the password from `APP_PASSWORD`. Only the health check, the icons and the install manifest load without it.

- Each phone, laptop or TV signs in once and stays signed in for 180 days. A phone that installed the app to its Home Screen signs in once inside the installed app too (iOS keeps it separate from Safari).
- Sign-in sets an `HttpOnly`, `SameSite=Lax` cookie, marked `Secure` behind HTTPS. It's signed with a random secret the server creates in its data volume (`session-secret`) on first start.
- Wrong passwords are slowed down, and after 10 misses from the same address that address waits 15 minutes.
- Writes from other websites are refused, even for someone who is signed in.
- **Changing `APP_PASSWORD` signs every device out.** Edit `.env`, then `./deploy.sh main` or `docker compose -f docker-compose.main.yml up -d`.
- Anyone can sign themselves out under Menu > Sign out on this device.

Pick something easy to type on a phone but hard to guess: three or four random words with a number works well. Share it with your friends in person or in your group chat, not in the repo. `.env` is in `.gitignore`.

---

## Players

The app keeps one list of everyone who plays. Seats are picked from that list at the start of each game, so stats and history follow each person no matter who they partner with.

- `SEED_PLAYERS="Sami,David,Elie,Rami"` in `.env` fills the list the very first time the server starts. After that the variable is ignored.
- Add people from any seat picker or Menu > Players. Rename them there too; their history keeps up. Hiding someone takes them out of the pickers but keeps their stats.
- Each phone asks "Who are you?" once, which turns on My stats and shows you as online in the seat picker.

---

## Data and backups

Everything lives in the container's `/data` folder, kept in the named volume (`wara2-main-data`):

- `players.json`: the player list
- `state.json`: the game in progress, team names and rules
- `archive.json`: every finished game, which the Hall of Shame and player stats are built from
- `session-secret`: signs the sign-in cookies (delete it to sign everyone out)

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
| `APP_PASSWORD` | none, required | The shared password. Changing it signs everyone out. |
| `SEED_PLAYERS` | empty   | Comma-separated names to start the player list with, first start only. |
| `LOG_REQUESTS` | `0`     | `1` logs every request to the container output. |
| `PORT`         | `8080`  | Port inside the container. Leave it; change the host port in the compose file. |
| `DATA_DIR`     | `/data` | Where the JSON files go inside the container. |
