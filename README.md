# J03huaY Arcade API

The backend for two-player online Battleship on [The Arcade](https://j03huay-arcade.onrender.com).
It is a [Hono](https://hono.dev) app on Node that stores accounts, login sessions and games
in MongoDB Atlas. The SvelteKit site ([J03huaY/J03huaY-arcade](https://github.com/J03huaY/J03huaY-arcade))
calls it from its server; browsers never talk to it directly.

**Live API:** <https://j03huay-arcade-api.onrender.com> (health check: [`/api/health`](https://j03huay-arcade-api.onrender.com/api/health))

```
Browser ──> SvelteKit server (Render) ──> this API (Render) ──> MongoDB Atlas
            keeps the token in an          checks the token,
            httpOnly cookie                runs the game rules
```

The Battleship rules (random boards, valid shots, updating a board, game over) come from my
npm package [`@firefly13/arcade-core`](https://www.npmjs.com/package/@firefly13/arcade-core),
the same package that runs the site's 2048 game.

## Endpoints

Every request and response body is JSON. Errors always look like `{ "error": "short message" }`;
a validation error also lists the bad fields: `{ "error": "Invalid input", "fields": { "email": "..." } }`.

Routes marked **login** need the header `Authorization: Bearer <token>`, using the token from
signup or login. Without a valid token they answer `401`.

### Accounts

| Method | Path               | Auth  | Success | Does                                         |
| ------ | ------------------ | ----- | ------- | -------------------------------------------- |
| GET    | `/api/health`      |       | 200     | `{ ok: true }`, for Render's health check    |
| POST   | `/api/auth/signup` |       | 201     | create an account and log in                 |
| POST   | `/api/auth/login`  |       | 200     | log in                                       |
| GET    | `/api/auth/me`     | login | 200     | the logged-in user                           |
| POST   | `/api/auth/logout` | login | 200     | end this session (the token stops working)   |

`signup` takes `{ username, email, password }`:

- **username**: 3–20 letters, numbers or underscores (spaces around it are trimmed)
- **email**: must look like `name@domain.tld`; stored trimmed and lowercased
- **password**: 8–72 characters (bcrypt only reads the first 72)

`login` takes `{ email, password }`. Both answer `{ user: { id, username, email }, token }`.
A used email gets `409`; a wrong email or password gets `401`.

### Games

| Method | Path                     | Auth     | Success | Does                                              |
| ------ | ------------------------ | -------- | ------- | ------------------------------------------------- |
| GET    | `/api/games`             | login    | 200     | `{ waiting, mine }`: games to join, and your games |
| POST   | `/api/games`             | login    | 201     | start a game and wait for an opponent             |
| GET    | `/api/games/:id`         | optional | 200     | one game, as you are allowed to see it            |
| POST   | `/api/games/:id/players` | login    | 201     | join a waiting game; the creator shoots first     |
| POST   | `/api/games/:id/shots`   | login    | 201     | fire at `{ x, y }` on the opponent's board        |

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

## How it works

- **Passwords** are hashed with bcrypt before they are stored. The hash never leaves the
  server: every user in a response goes through `publicUser()`.
- **Sessions** are random 32-byte tokens stored in a `sessions` collection. They last 7 days;
  a TTL index on `expiresAt` makes MongoDB delete old ones by itself.
- **Indexes**: `users.email` is unique, so two accounts cannot share an email.
- **Joining** uses an update that only matches a game whose status is still `waiting`, so if
  two people press Join at the same moment, only one gets in.

```
src/
├── server.js          connects to MongoDB, then starts listening
├── app.js             the Hono app: health check, routes, 404 and error handlers
├── db.js              connectDb / getDb / closeDb, and the indexes
├── users.js           publicUser(): the safe version of a user
├── auth/              password hashing, sessions, the requireUser / optionalUser
│                      middleware, and signup / login validation
├── games/             validateShot, isValidGameId, and gameView / gameSummary,
│                      which hide the opponent's ships
└── routes/            auth.js (/api/auth) and games.js (/api/games)
test/                  127 tests with Node's built-in test runner
```

## Running it locally

You need Node 22 or newer and a MongoDB Atlas cluster (the free tier is enough).

```bash
npm install
cp .env.example .env    # then put your own MONGODB_URI in .env
npm run dev             # restarts when a file changes
```

The API listens on <http://localhost:3000>. Environment variables:

| Name          | Example                       | Notes                                   |
| ------------- | ----------------------------- | --------------------------------------- |
| `MONGODB_URI` | `mongodb+srv://...`           | required; keep it out of git            |
| `DB_NAME`     | `arcade`                      | defaults to `arcade`                    |
| `PORT`        | `3000`                        | defaults to `3000`; Render sets it      |

## Tests

```bash
npm test
```

The unit tests need nothing. The route tests use a real MongoDB: they read `MONGODB_URI` from
`.env` but work in separate databases (`arcade_test` and `arcade_test_games`) that are emptied
first and deleted afterwards, so real data is never touched. Without `MONGODB_URI` they are skipped.

## Deployment

Deployed as a Render **Web Service** from the `main` branch:

- Build command: `npm ci`
- Start command: `npm start`
- Health check path: `/api/health`
- Environment: `MONGODB_URI`, `DB_NAME=arcade`
- In Atlas, **Network Access** allows `0.0.0.0/0`, because Render's free tier has no fixed IP.

The free tier sleeps after 15 minutes without traffic, so the first request after a break can
take about a minute.
