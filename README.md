# J03huaY Arcade API

The backend for [The Arcade](https://j03huay-arcade.onrender.com): accounts (password or GitHub
login), two-player Battleship, and live Liar's Dice rooms for 3 to 6 players. It is a
[Hono](https://hono.dev) app on Node that keeps accounts, login sessions and games in MongoDB
Atlas, and serves a WebSocket for the live games. The SvelteKit site
([J03huaY/J03huaY-arcade](https://github.com/J03huaY/J03huaY-arcade)) calls the HTTP routes from
its own server; the only connection a browser makes to this API is the Liar's Dice WebSocket.

**Live API:** <https://j03huay-arcade-api.onrender.com> (health check: [`/api/health`](https://j03huay-arcade-api.onrender.com/api/health))

```
Browser ──HTTP──> SvelteKit server (Render) ──HTTP──> this API (Render) ──> MongoDB Atlas
   │              keeps the token in an               checks the token,
   │              httpOnly cookie                     runs the game rules
   │                                                        ▲
   └──────────── WebSocket /ws, with a ticket ──────────────┘  live Liar's Dice rooms
```

The game rules come from my npm package
[`@firefly13/arcade-core`](https://www.npmjs.com/package/@firefly13/arcade-core): boards and shots
for Battleship, dice, bids and challenges for Liar's Dice. The site's 2048 game uses the same
package.

## Endpoints

Every request and response body is JSON. Errors always look like `{ "error": "short message" }`;
a validation error also lists the bad fields: `{ "error": "Invalid input", "fields": { "email": "..." } }`.

Routes marked **login** need the header `Authorization: Bearer <token>`, using the token from
signup or login. Without a valid token they answer `401`.

### Accounts

| Method | Path               | Auth  | Success | Does                                                 |
| ------ | ------------------ | ----- | ------- | ---------------------------------------------------- |
| GET    | `/api/health`      |       | 200     | `{ ok: true }`, for Render's health check            |
| POST   | `/api/auth/signup` |       | 201     | create an account and log in                         |
| POST   | `/api/auth/login`  |       | 200     | log in with email and password                       |
| POST   | `/api/auth/github` |       | 200     | log in with GitHub ([below](#log-in-with-github))    |
| GET    | `/api/auth/me`     | login | 200     | the logged-in user                                   |
| POST   | `/api/auth/logout` | login | 200     | end this session (the token stops working)           |
| POST   | `/api/auth/ticket` | login | 200     | `{ ticket }` for the WebSocket ([below](#tickets))   |

`signup` takes `{ username, email, password }`:

- **username**: 3–20 letters, numbers or underscores (spaces around it are trimmed)
- **email**: must look like `name@domain.tld`; stored trimmed and lowercased
- **password**: 8–72 characters (bcrypt only reads the first 72)

`login` takes `{ email, password }`. Signup, login and GitHub login all answer
`{ user: { id, username, email }, token }`. A used email gets `409`. A wrong email or password
gets `401`, and so does a password login to an account that was made with GitHub, because it has
no password.

### Battleship

| Method | Path                     | Auth     | Success | Does                                               |
| ------ | ------------------------ | -------- | ------- | -------------------------------------------------- |
| GET    | `/api/games`             | login    | 200     | `{ waiting, mine }`: games to join, and your games |
| POST   | `/api/games`             | login    | 201     | start a game and wait for an opponent              |
| GET    | `/api/games/:id`         | optional | 200     | one game, as you are allowed to see it             |
| POST   | `/api/games/:id/players` | login    | 201     | join a waiting game; the creator shoots first      |
| POST   | `/api/games/:id/shots`   | login    | 201     | fire at `{ x, y }` on the opponent's board         |

- `GET /api/games/:id`: logged-out visitors may only see finished games (`401` otherwise);
  any logged-in user can watch any game. A bad id is `400`, an unknown one `404`.
- `POST .../players`: `409` if you are already in the game or it is not waiting.
- `POST .../shots`: `x` and `y` are whole numbers from 0 to 9 (column, row). `403` if you are
  not a player; `409` if the game is not being played, it is not your turn, or that square
  was already fired at. The answer is `{ shot: { x, y, hit, sunk }, game }`, where `sunk` is
  the name of the ship this shot sank, or `null`.

A game in a response looks like this:

```js
{
  id: '6b15e661590d47695e41bf9f',
  status: 'playing',                 // 'waiting' | 'playing' | 'finished'
  players: [{ id, username }],       // the creator first
  turn: '<player id>',               // who shoots next (null unless playing)
  winner: null,                      // the winner's id once finished
  boards: [{ playerId, board, sunk }],
  lastShot: { playerId, x, y, hit, sunk } | null,
  createdAt: '2026-12-06T21:40:00.000Z'
}
```

`board` is 10×10 and read as `board[y][x]`; each square is `{ ship, fired }`.
**The opponent's unhit ships are never sent:** on any board that is not yours, squares nobody
fired at come back as `{ ship: null, fired: false }`, so the browser cannot cheat. The game
list (`GET /api/games`) leaves `boards` and `lastShot` out.

### Liar's Dice rooms

| Method | Path                 | Auth  | Success | Does                                          |
| ------ | -------------------- | ----- | ------- | --------------------------------------------- |
| POST   | `/api/liarsdice`     | login | 201     | make a room; answers `{ gameId }`             |
| GET    | `/api/liarsdice/:id` | login | 200     | `{ status }`: may this user open the room?    |

- `POST /api/liarsdice`: the creator becomes the room's first player. The id is a random UUID,
  and the room's link on the site (`/games/liarsdice/<gameId>`) is what players share.
- `GET /api/liarsdice/:id`: `404` if there is no such room. `409` if the game has started (or
  finished) and you are not one of its players. Players always get `200`, so they can come back
  after a dropped connection.

Everything else about a room happens over the WebSocket.

## Liar's Dice over WebSocket

Connect to `/ws` (`wss://j03huay-arcade-api.onrender.com/ws` in production). The server keeps
every live room in memory (`src/rooms.js`), checks every message, and after each change sends
each player the room as they are allowed to see it.

### Tickets

A browser cannot send the site's session cookie to this API, and page scripts must never see the
session token. So the browser gets a ticket instead:

1. The room page calls the site's `POST /ticket`, whose server calls `POST /api/auth/ticket` with
   the user's session token.
2. The API answers with a ticket: the user's id, username and an expiry 30 seconds ahead, signed
   with HMAC-SHA256 using `TICKET_SECRET` (`src/auth/tickets.js`).
3. The page opens the socket and sends the ticket in its first message, `join`. The server checks
   the signature (with `timingSafeEqual`) and the expiry, and takes the player's identity from the
   ticket only.

GitHub users get tickets exactly like password users: a ticket only needs a session.

### Messages

Every message, in both directions, is JSON with a type and a payload:

```js
{ type: 'bid', payload: { quantity: 3, face: 5 } }
```

From the browser:

| `type`      | `payload`            | Accepted when                                                   |
| ----------- | -------------------- | --------------------------------------------------------------- |
| `join`      | `{ ticket, gameId }` | it is the first message on this socket                          |
| `start`     | none                 | the room is waiting and at least 3 of its players are connected |
| `bid`       | `{ quantity, face }` | it is your turn, and the bid is legal and higher than the last  |
| `challenge` | none                 | it is your turn, and this round already has a bid               |

From the server:

| `type`  | `payload`                                 | Sent                                                          |
| ------- | ----------------------------------------- | ------------------------------------------------------------- |
| `state` | the room as you may see it (below)        | to everyone in the room, after every change                   |
| `error` | `{ message }`, e.g. `'Not your turn yet'` | only to the sender, when a message is refused; nothing changes |

A message that is not JSON, not an object, or of an unknown type gets an `error` too. No message
can declare a winner or change someone's dice: the server works out every result itself.

A `state` payload:

```js
{
  gameId: '0b6d9a52-…',
  status: 'playing',                 // 'waiting' | 'playing' | 'finished'
  players: [                         // in turn order
    { userId, username, diceCount: 5, status: 'online' }   // or 'disconnected'
  ],
  turn: '<userId>',                  // whose move it is (null unless playing)
  prevBid: { quantity: 3, face: 5, by: '<userId>' },      // null at the start of a round
  myDice: [2, 5, 5, 1, 6],           // your own dice only
  lastReveal: {                      // the last challenge (null before the first one)
    bid: { quantity: 3, face: 5, by: '<userId>' },
    challenger: '<userId>',
    realCount: 4,                    // dice that counted, ones included
    valid: true,                     // true: the bid held, so the challenger lost a die
    loser: '<userId>',
    dice: [{ userId, dice: [2, 5, 5, 1, 6] }]   // everyone's dice in that round
  },
  winner: null                       // the winner's userId once finished
}
```

**Hidden information:** while a round is played, nobody receives anyone else's dice, only their
`diceCount`. `generateView()` builds a separate payload for each player, and `sendView()` sends
each one only to that player's socket. Everyone's dice appear only in `lastReveal`, once a
challenge has ended that round.

### Rules the server enforces

Liar's Dice has many variants. This one:

- **3 to 6 players.** Only players who are connected when someone presses Start are dealt in.
  Turns go in the order they joined the room, and the first of them bids first.
- Everyone starts with **5 dice**. The server rolls them at the start of every round, and each
  player sees only their own.
- A bid is a quantity and a face from **2 to 6**: you **cannot bid on ones**.
- **Ones are wild**: they count as every face.
- Each bid must be **higher** than the last: more dice (any face), or the same number of dice with
  a higher face.
- Instead of bidding, the player whose turn it is may **challenge** the last bid. All dice are
  counted, ones included. If there are at least as many as the bid says (an exact count holds),
  the challenger loses a die; otherwise the bidder does.
- The loser of a challenge starts the next round (or, if they are out or offline, the next player
  does), and everyone still in rolls again. A player with no dice is out; the last player with
  dice wins.

The checks come from `@firefly13/arcade-core`: `isHigherBid` for bids, `resolveChallenge` for
challenges, and `rollDice` for every roll.

### Disconnects and reconnecting

- **Presence:** as soon as a player's socket closes (a closed tab, a lost connection), everyone
  sees them as `disconnected`.
- **Skipped turns:** the game never waits for a missing player. If it was their turn, it passes to
  the next player who has dice and is connected, and their turns keep being skipped while they
  are gone. Their dice stay on the table and still count in challenges.
- **Coming back:** opening the room link again puts the player back in their seat. The server
  sends them the current state, including their own dice, and their turns resume. A new
  connection replaces the old one, so two tabs never play for the same person.
- **Too few players:** the game needs at least 2 players who still have dice and are connected.
  If it falls below that, it ends: the one still there wins, or nobody does if no one is left.
- **Latecomers:** once a game has started, `GET /api/liarsdice/:id` answers `409` to anyone who
  was not dealt in, and the socket refuses their `join`. A room also refuses a 7th player.

### Saved games

Live rooms exist only in memory, so restarting the API ends any game in progress. When a game
finishes, it is saved to the `liarsdice_games` collection:

```js
{
  gameId: '0b6d9a52-…',
  players: [{ userId, username }],   // userId is an ObjectId, as in users
  winner: ObjectId('…'),             // or null if nobody was left
  finishedAt: ISODate('…')
}
```

## Log in with GitHub

The site sends the user to GitHub and checks the `state` parameter when they come back (see the
[site's README](https://github.com/J03huaY/J03huaY-arcade#log-in-with-github)). Its server then
posts the one-time `code` to `POST /api/auth/github` as `{ code }`. The API does the rest, so the
client secret never leaves this server:

1. It trades the code for an access token at `https://github.com/login/oauth/access_token`, using
   `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` from the environment. A used, expired or made-up
   code gets `401`.
2. It reads the GitHub user (`/user`) and their email addresses (`/user/emails`; this is why the
   site asks for the `user:email` scope), and uses the **primary, verified** email, lowercased.
   Without one, the answer is `400`.
3. It looks the account up by **GitHub user id** (`githubId`). That number never changes, so
   renaming the GitHub account or changing its email still finds the same account.
4. If there is none, it creates one. The username is the GitHub login with `-` changed to `_`,
   cut to 20 characters, so it fits the username rules. The account has no password.
5. It starts a session and answers like password login: `{ user, token }`.

### Same email as a password account

If a **password** account already uses that email, the GitHub login is **refused** with `409`:
"This email already has an account. Log in with your password." The two accounts are not linked.

Why: signup never checks that people own the email they type. Someone could make a password
account with *your* email before you ever visit. If a GitHub login with that email went into the
existing account, you would be playing in an account whose password a stranger knows. Refusing
only costs someone who already has a password account with the same email: they keep logging in
with their password.

The other direction is closed too: a password login to an account made with GitHub answers `401`
("This account logs in with GitHub").

### One OAuth app per environment

Development and production use separate GitHub OAuth apps, each with its own client ID and secret.
The callback is a page on the site, not on the API:

| App         | Homepage URL                          | Authorization callback URL                                 |
| ----------- | ------------------------------------- | ---------------------------------------------------------- |
| development | `http://localhost:5173`               | `http://localhost:5173/auth/github/callback`               |
| production  | `https://j03huay-arcade.onrender.com` | `https://j03huay-arcade.onrender.com/auth/github/callback` |

## How it works

- **Passwords** are hashed with bcrypt before they are stored. The hash never leaves the
  server: every user in a response goes through `publicUser()`.
- **Sessions** are random 32-byte tokens stored in a `sessions` collection. They last 7 days;
  a TTL index on `expiresAt` makes MongoDB delete old ones by itself.
- **Indexes**: `users.email` is unique, so two accounts cannot share an email. `users.githubId`
  is unique and sparse (password accounts have none), so one GitHub account can never make two.
- **Joining** a Battleship game uses an update that only matches a game whose status is still
  `waiting`, so if two people press Join at the same moment, only one gets in.

```
src/
├── server.js          connects to MongoDB, then starts listening
├── app.js             the Hono app: health check, routes, the /ws WebSocket, 404 and error handlers
├── db.js              connectDb / getDb / closeDb, and the indexes
├── users.js           publicUser(): the safe version of a user
├── rooms.js           live Liar's Dice rooms: generateView / sendView, turns, game over, saveGame
├── auth/              password hashing, sessions, WebSocket tickets, the requireUser /
│                      optionalUser middleware, and signup / login validation
├── games/             validateShot, isValidGameId, and gameView / gameSummary,
│                      which hide the opponent's ships
└── routes/            auth.js (/api/auth), games.js (/api/games), liarsDice.js (/api/liarsdice)
test/                  127 tests with Node's built-in test runner
```

## Running it locally

You need Node 22 or newer and a MongoDB Atlas cluster (the free tier is enough). For GitHub login,
also register a development OAuth app (GitHub → Settings → Developer settings → OAuth Apps → New
OAuth App) with the development URLs [above](#one-oauth-app-per-environment).

```bash
npm install
cp .env.example .env    # then fill in your own values (see the table below)
npm run dev             # restarts when a file changes
```

The API listens on <http://localhost:3000>, and the WebSocket on `ws://localhost:3000/ws`.
Environment variables:

| Name                   | Example                | Notes                                                              |
| ---------------------- | ---------------------- | ------------------------------------------------------------------ |
| `MONGODB_URI`          | `mongodb+srv://...`    | required; keep it out of git                                       |
| `DB_NAME`              | `arcade_dev`           | defaults to `arcade`, the production database; use another name locally |
| `PORT`                 | `3000`                 | defaults to `3000`; Render sets it                                 |
| `TICKET_SECRET`        | a long random string   | signs WebSocket tickets; production has its own                    |
| `GITHUB_CLIENT_ID`     | from your OAuth app    | the site's `.env` has the same ID                                  |
| `GITHUB_CLIENT_SECRET` | from your OAuth app    | only here: never in the site, never in git                         |

One way to make a `TICKET_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

To play, run the site as well: see [J03huaY-arcade](https://github.com/J03huaY/J03huaY-arcade#local-development).

## Tests

```bash
npm test
```

The tests cover the health check, accounts and Battleship. The unit tests need nothing. The route
tests use a real MongoDB: they read `MONGODB_URI` from `.env` but work in separate databases
(`arcade_test` and `arcade_test_games`) that are emptied first and deleted afterwards, so real
data is never touched. Without `MONGODB_URI` they are skipped.

## Deployment

Deployed as a Render **Web Service** from the `main` branch:

- Build command: `npm ci`
- Start command: `npm start`
- Health check path: `/api/health`
- Environment: `MONGODB_URI`, `DB_NAME=arcade`, `TICKET_SECRET` (its own random value), and
  `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` from the **production** OAuth app
- In Atlas, **Network Access** allows `0.0.0.0/0`, because Render's free tier has no fixed IP.

The free tier sleeps after 15 minutes without traffic, so the first request after a break can
take about a minute. A deploy restarts the server, which ends any Liar's Dice game in progress.
