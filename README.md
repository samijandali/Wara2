# Wara2 · ورق

Live at https://wara2.samijandali.com (password protected).

Scoreboard for Tarneeb, Likha, Tarneeb 400 and Trix nights. The board goes up on the TV, and your phone is the remote.

- **Behind a password:** one shared password for your crew. Each device signs in once.
- **Players, not names:** pick everyone from one shared list when you set up a game. Stats follow each person, whoever they partner with: wins, bids made, sets, kaboots, best partner, Queens eaten. Each phone says who's holding it, for My stats.
- **Tarneeb:** two teams of two, bids 7 to 13. Tap the bidder and the tricks they took. Add the bid only when they got set. The whole round fits on one phone screen.
- **Likha:** four seats around a table, the Queen of ♠ and 10♦ (with doubling), one row a player for everything they took, a "Rest" button for the remaining hearts, lowest score wins.
- **Tarneeb 400:** everyone bids for themselves and hearts are always trump. One row a player: set the bid, tap Missed for whoever didn't make it. First to 41 wins, as long as their partner is above zero.
- **Trix:** four kingdoms of five contracts, 20 rounds, highest score wins. The app keeps track of whose kingdom it is and which contracts are left, and handles doubled Kings and Queens.
- **Phone as the remote:** open the same address on the laptop plugged into the TV and on your phones. Every round shows up on every screen right away.
- **Made for phones:** installs to the Home Screen and opens full screen. It keeps the screen awake during a game, vibrates on Android, works offline, and catches up when it's back online.
- **Quick start:** "Same crew as last time?" deals a new game in one tap, with your house rules remembered.
- **Player ratings:** one score per person for each kind of game, starting at 1000. It accounts for who you played with and against, so beating a stronger pair earns more. Ranked after 5 games.
- **Fair teams:** pairs four people into the closest match by rating, or shuffle for a random draw.
- **Bidding stats:** each person's average bid, how often they make it, and whether they bid too high or too safe (after 10 bids). Averages use only rounds where a bid was entered.
- **Milestones:** 50 wins, first kaboot, 5 wins in a row and more, on each profile and on the win screen when someone reaches one.
- **Fix any round:** tap a round in History to change or delete it. Scores, the winner and the stats follow.
- **Game night:** tick who's here and the app picks the next four after every game, starting with whoever sat out and mixing up the partners. Tonight's wins are kept alongside.
- **Tournaments:** knockout or round robin for 3 to 16 pairs (round robin up to 8), across as many tables as you like. The bracket fills itself in from the finished games.
- **Several tables:** two groups can play at once. Each table has its own game; the stats are shared.
- **Scan to join:** the TV shows a QR code that opens that table on a phone (the password is still needed).
- **Seasons, streaks and head to head:** the Hall of Shame shows one month or all time. A night runs until 6 in the morning, so late games count for the night before.
- **Night recap:** a picture with the night's winner, best pair and worst set, ready for the group chat.
- **Seat picker:** tap four names in a row to fill the seats (people with the app open show first), or shuffle.
- **Four tabs:** Play, Stats, Players and More. The version number is at the bottom of More.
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

The address picks the layout, and More > Screens and TV switches it:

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
public/app.js        The app (no framework, no build step)
public/games.js      The list of games, the Tarneeb 400 and Trix screens, and the game pictures
public/logic.js      Scoring rules, stats, fair teams and the night recap (pure functions)
public/event-logic.js  Game night rotation, brackets and round robins (pure functions)
public/event-views.js  The game night and tournament pages
public/fonts, public/vendor   Lalezar and Baloo Bhaijaan 2 (OFL), qrcode-generator 2.0.4 (MIT)
public/app.css       Styles
public/sw.js         Service worker for offline use
public/manifest.webmanifest, public/icons/   Install metadata and icons
test/                Server and scoring tests (node --test)
```

- `POST /login`, `POST /logout`: sign in with the password (sets a signed session cookie) and out.
- `GET /api/players`, `POST /api/players`, `PATCH /api/players/:id`: the player list (add, rename, hide).
- `GET /api/tables`, `POST /api/tables`, `DELETE /api/tables/:id`: the tables. Table 1 (`main`) always exists.
- `GET /api/tables/:id/state`, `PUT /api/tables/:id/state`: the game at a table (`/api/state` is Table 1). The newest revision wins. An older save gets `409` back with the current game.
- `GET /api/events?table=<id>&me=<player id>`: Server-Sent Events: `state` on every change at that table, `tables` when a table opens, closes or moves on a round, `gone` when it closes, `players` when the list changes, `archive` when a game finishes, `presence` for who has the app open.
- `GET /api/events-state`, `PUT /api/events-state/night|cups`: the game night and the tournaments. A save names the revision it started from (`base`) and gets `409` with the current one if another screen was first. Sent to every screen as `events`.
- `GET /api/archive`, `PUT /api/archive/:id`, `DELETE /api/archive/:id`, `DELETE /api/archive`: finished games.
- `GET /api/health`: the only API route that works without signing in.

Each screen saves to its own storage first and then to the server, so a dropped connection never loses a round.
