# Wara2 · ورق

Live at https://wara2.samijandali.com (password protected).

Scoreboard for Tarneeb and Likha nights. The board goes up on the TV, and your phone is the remote.

- **Behind a password:** one shared password for your crew. Each device signs in once.
- **Players, not names:** pick everyone from one shared list when you set up a game. Stats follow each person, whoever they partner with: wins, bids made, sets, kaboots, best partner, Queens eaten. Each phone says who's holding it, for My stats.
- **Tarneeb:** two teams of two, bids 7 to 13. Pick the team and the tricks they took. Add the bid only when they got set.
- **Likha:** four seats around a table, the Queen of ♠ and 10♦ (with doubling), hearts counted with a "rest" button, lowest score wins.
- **Phone as the remote:** open the same address on the laptop plugged into the TV and on your phones. Every round shows up on every screen right away.
- **Made for phones:** installs to the Home Screen and opens full screen. It keeps the screen awake during a game, vibrates on Android, works offline, and catches up when it's back online.
- **Seat picker:** tap a seat and pick from the list (people with the app open show first), or shuffle teams.
- **Hall of Shame:** all-time stats per person (sets, kaboots, Queens eaten, who owes the tea), a score chart and a shot clock for slow players.

## Run it locally

Needs Node 20 or newer. There are no npm dependencies.

```bash
APP_PASSWORD=test SEED_PLAYERS="Sami,David,Elie,Rami" npm start   # http://localhost:8080
npm test             # server tests
```

Data goes to `./data`. Open `http://localhost:8080/#tv` in one window and `http://localhost:8080/#remote` in another to see the sync.

## Deploy

See [DEPLOY.md](DEPLOY.md). On the server:

```bash
./deploy.sh main     # port 3101
./deploy.sh uat      # port 3100
```

## Screens

The address picks the layout, and the Screens sheet in the app switches it:

| Address  | Layout |
|----------|--------|
| `/`      | Board and entry pad side by side on laptops, the remote on phones |
| `/#tv`   | Board only, big enough to read across the room |
| `/#remote` | Entry pad with compact scores and a History tab |

Laptop shortcuts: **U** undo, **C** shot clock, **F** full screen.

## How it's built

```
server.js            Node http server: static files, JSON API, Server-Sent Events
public/index.html    App shell
public/app.js        The whole app (no framework, no build step)
public/app.css       Styles
public/sw.js         Service worker for offline use
public/manifest.webmanifest, public/icons/   Install metadata and icons
test/                Server tests (node --test)
```

- `POST /login`, `POST /logout`: sign in with the password (sets a signed session cookie) and out.
- `GET /api/players`, `POST /api/players`, `PATCH /api/players/:id`: the player list (add, rename, hide).
- `GET /api/state`, `PUT /api/state`: the shared game. The newest revision wins. An older save gets `409` back with the current game.
- `GET /api/events?me=<player id>`: Server-Sent Events: `state` on every change, `players` when the list changes, `archive` when a game finishes, `presence` for who has the app open.
- `GET /api/archive`, `PUT /api/archive/:id`, `DELETE /api/archive/:id`, `DELETE /api/archive`: finished games.
- `GET /api/health`: the only API route that works without signing in.

Each screen saves to its own storage first and then to the server, so a dropped connection never loses a round.
