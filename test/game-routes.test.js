// These tests talk to a real MongoDB, like auth-routes.test.js, but use their own
// database ("arcade_test_games") so the two files can run at the same time.
// Without MONGODB_URI (no .env), they are skipped.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { app } from '../src/app.js';
import { closeDb, connectDb, ensureIndexes, getDb } from '../src/db.js';

const uri = process.env.MONGODB_URI;
const TEST_DB = 'arcade_test_games';

let counter = 0;

function request(method, path, { body, token } = {}) {
	const headers = {};
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	if (token) headers.Authorization = `Bearer ${token}`;
	return app.request(path, {
		method,
		headers,
		body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
	});
}

/** Signs up a fresh player and returns { id, username, token }. */
async function newPlayer() {
	counter++;
	const res = await request('POST', '/api/auth/signup', {
		body: { username: `gamer_${counter}`, email: `gamer${counter}@example.com`, password: 'longenough' }
	});
	assert.equal(res.status, 201, 'signup failed');
	const { user, token } = await res.json();
	return { ...user, token };
}

/** Creates a game as `player` and returns its view. */
async function createGame(player) {
	const res = await request('POST', '/api/games', { token: player.token });
	assert.equal(res.status, 201, 'creating a game failed');
	return (await res.json()).game;
}

/** Creates a game as `creator`, has `joiner` join it, and returns its id. */
async function startGame(creator, joiner) {
	const game = await createGame(creator);
	const res = await request('POST', `/api/games/${game.id}/players`, { token: joiner.token });
	assert.equal(res.status, 201, 'joining the game failed');
	return game.id;
}

/** The stored game document, straight from the database. */
const storedGame = (id) => getDb().collection('games').findOne({ _id: new ObjectId(id) });

/** [x, y] of every square on a board that has a ship (or, with false, no ship). */
function squares(board, withShip = true) {
	const found = [];
	board.forEach((row, y) =>
		row.forEach((cell, x) => {
			if ((cell.ship !== null) === withShip) found.push([x, y]);
		})
	);
	return found;
}

const shoot = (player, id, x, y) =>
	request('POST', `/api/games/${id}/shots`, { token: player.token, body: { x, y } });

/** How many squares of a board in a response show a ship that was not fired at. */
const visibleUnhitShips = (board) => board.flat().filter((c) => c.ship !== null && !c.fired).length;

describe('game routes', { skip: !uri && 'MONGODB_URI is not set' }, () => {
	let amy;
	let ben;
	let cat;

	before(async () => {
		const db = await connectDb(uri, TEST_DB);
		await db.dropDatabase();
		await ensureIndexes(db);
		amy = await newPlayer();
		ben = await newPlayer();
		cat = await newPlayer();
	});

	after(async () => {
		await getDb().dropDatabase();
		await closeDb();
	});

	describe('POST /api/games', () => {
		test('401 without a token', async () => {
			const res = await request('POST', '/api/games');
			assert.equal(res.status, 401);
		});

		test('201 with a waiting game that has the creator as its only player', async () => {
			const res = await request('POST', '/api/games', { token: amy.token });
			assert.equal(res.status, 201);
			const { game } = await res.json();
			assert.equal(game.status, 'waiting');
			assert.deepEqual(game.players, [{ id: amy.id, username: amy.username }]);
			assert.equal(game.turn, null);
			assert.equal(game.winner, null);
			assert.equal(game.lastShot, null);
		});

		test('the creator sees their own fleet: 17 ship squares', async () => {
			const game = await createGame(amy);
			assert.equal(game.boards.length, 1);
			assert.equal(game.boards[0].playerId, amy.id);
			assert.equal(squares(game.boards[0].board).length, 17);
		});

		test('both fleets are placed on the server when the game is created', async () => {
			const game = await createGame(amy);
			const stored = await storedGame(game.id);
			assert.equal(stored.boards.length, 2);
			for (const board of stored.boards) assert.equal(squares(board).length, 17);
		});

		test('each new game is a different game', async () => {
			const first = await createGame(amy);
			const second = await createGame(amy);
			assert.notEqual(first.id, second.id);
		});
	});

	describe('POST /api/games/:id/players', () => {
		test('401 without a token', async () => {
			const game = await createGame(amy);
			const res = await request('POST', `/api/games/${game.id}/players`);
			assert.equal(res.status, 401);
		});

		test('400 for an id that is not a game id', async () => {
			const res = await request('POST', '/api/games/not-an-id/players', { token: ben.token });
			assert.equal(res.status, 400);
		});

		test('404 for a game that does not exist', async () => {
			const res = await request('POST', `/api/games/${new ObjectId()}/players`, { token: ben.token });
			assert.equal(res.status, 404);
		});

		test('201: the game starts, and the creator shoots first', async () => {
			const game = await createGame(amy);
			const res = await request('POST', `/api/games/${game.id}/players`, { token: ben.token });
			assert.equal(res.status, 201);
			const joined = (await res.json()).game;
			assert.equal(joined.status, 'playing');
			assert.deepEqual(
				joined.players.map((p) => p.id),
				[amy.id, ben.id]
			);
			assert.equal(joined.turn, amy.id);
			assert.equal(joined.boards.length, 2);
		});

		test('409 when you join your own game', async () => {
			const game = await createGame(amy);
			const res = await request('POST', `/api/games/${game.id}/players`, { token: amy.token });
			assert.equal(res.status, 409);
		});

		test('409 when the game already has two players', async () => {
			const id = await startGame(amy, ben);
			const res = await request('POST', `/api/games/${id}/players`, { token: cat.token });
			assert.equal(res.status, 409);
		});
	});

	describe('GET /api/games', () => {
		test('401 without a token', async () => {
			const res = await request('GET', '/api/games');
			assert.equal(res.status, 401);
		});

		test('200 with waiting and mine lists', async () => {
			const res = await request('GET', '/api/games', { token: amy.token });
			assert.equal(res.status, 200);
			const body = await res.json();
			assert.ok(Array.isArray(body.waiting));
			assert.ok(Array.isArray(body.mine));
		});

		test('a new game is in the creator’s mine, and in other players’ waiting', async () => {
			const game = await createGame(amy);
			const forAmy = await (await request('GET', '/api/games', { token: amy.token })).json();
			const forBen = await (await request('GET', '/api/games', { token: ben.token })).json();
			assert.ok(forAmy.mine.some((g) => g.id === game.id));
			assert.ok(!forAmy.waiting.some((g) => g.id === game.id), 'you cannot join your own game');
			assert.ok(forBen.waiting.some((g) => g.id === game.id));
			assert.ok(!forBen.mine.some((g) => g.id === game.id));
		});

		test('once someone joins, the game leaves waiting and is in both players’ mine', async () => {
			const id = await startGame(amy, ben);
			const forBen = await (await request('GET', '/api/games', { token: ben.token })).json();
			const forCat = await (await request('GET', '/api/games', { token: cat.token })).json();
			assert.ok(forBen.mine.some((g) => g.id === id));
			assert.ok(!forCat.waiting.some((g) => g.id === id));
			assert.ok(!forCat.mine.some((g) => g.id === id));
		});

		test('the lists are summaries: no boards', async () => {
			await createGame(amy);
			const text = await (await request('GET', '/api/games', { token: ben.token })).text();
			assert.ok(!text.includes('"boards"'));
			assert.ok(!text.includes('"fired"'));
		});

		test('newest game first', async () => {
			const older = await createGame(cat);
			const newer = await createGame(cat);
			const { mine } = await (await request('GET', '/api/games', { token: cat.token })).json();
			assert.ok(mine.findIndex((g) => g.id === newer.id) < mine.findIndex((g) => g.id === older.id));
		});
	});

	describe('GET /api/games/:id', () => {
		test('400 for an id that is not a game id', async () => {
			const res = await request('GET', '/api/games/not-an-id', { token: amy.token });
			assert.equal(res.status, 400);
		});

		test('404 for a game that does not exist', async () => {
			const res = await request('GET', `/api/games/${new ObjectId()}`, { token: amy.token });
			assert.equal(res.status, 404);
		});

		test('401 for a logged-out visitor while the game is not over', async () => {
			const waiting = await createGame(amy);
			const playing = await startGame(amy, ben);
			assert.equal((await request('GET', `/api/games/${waiting.id}`)).status, 401);
			assert.equal((await request('GET', `/api/games/${playing}`)).status, 401);
		});

		test('a player sees their own fleet but none of the opponent’s unhit ships', async () => {
			const id = await startGame(amy, ben);
			const res = await request('GET', `/api/games/${id}`, { token: amy.token });
			assert.equal(res.status, 200);
			const { game } = await res.json();
			const mine = game.boards.find((b) => b.playerId === amy.id);
			const theirs = game.boards.find((b) => b.playerId === ben.id);
			assert.equal(squares(mine.board).length, 17);
			assert.equal(visibleUnhitShips(theirs.board), 0);
		});

		test('a logged-in player who is not in the game sees no unhit ships at all', async () => {
			const id = await startGame(amy, ben);
			const res = await request('GET', `/api/games/${id}`, { token: cat.token });
			assert.equal(res.status, 200);
			const { game } = await res.json();
			for (const { board } of game.boards) assert.equal(visibleUnhitShips(board), 0);
		});
	});

	describe('POST /api/games/:id/shots', () => {
		test('401 without a token', async () => {
			const id = await startGame(amy, ben);
			const res = await request('POST', `/api/games/${id}/shots`, { body: { x: 0, y: 0 } });
			assert.equal(res.status, 401);
		});

		test('400 for an id that is not a game id', async () => {
			const res = await shoot(amy, 'not-an-id', 0, 0);
			assert.equal(res.status, 400);
		});

		test('404 for a game that does not exist', async () => {
			const res = await shoot(amy, new ObjectId().toString(), 0, 0);
			assert.equal(res.status, 404);
		});

		test('400 with field errors for a square off the board or not a number', async () => {
			const id = await startGame(amy, ben);
			for (const body of [{ x: 10, y: 0 }, { x: 1.5, y: 2 }, { x: '3', y: 4 }, {}]) {
				const res = await request('POST', `/api/games/${id}/shots`, { token: amy.token, body });
				assert.equal(res.status, 400, JSON.stringify(body));
				assert.equal(typeof (await res.json()).fields, 'object');
			}
		});

		test('400 when the body is not JSON', async () => {
			const id = await startGame(amy, ben);
			const res = await request('POST', `/api/games/${id}/shots`, { token: amy.token, body: 'x=1&y=2' });
			assert.equal(res.status, 400);
		});

		test('403 when someone who is not in the game shoots', async () => {
			const id = await startGame(amy, ben);
			const res = await shoot(cat, id, 0, 0);
			assert.equal(res.status, 403);
		});

		test('409 while the game is still waiting for a second player', async () => {
			const game = await createGame(amy);
			const res = await shoot(amy, game.id, 0, 0);
			assert.equal(res.status, 409);
		});

		test('409 when it is not your turn', async () => {
			const id = await startGame(amy, ben);
			const res = await shoot(ben, id, 0, 0); // Amy shoots first
			assert.equal(res.status, 409);
		});

		test('201 for a hit: the shot is recorded and the turn passes', async () => {
			const id = await startGame(amy, ben);
			const [x, y] = squares((await storedGame(id)).boards[1])[0]; // one of Ben's ship squares
			const res = await shoot(amy, id, x, y);
			assert.equal(res.status, 201);
			const { shot, game } = await res.json();
			assert.deepEqual(shot, { x, y, hit: true, sunk: null });
			assert.equal(game.turn, ben.id);
			assert.deepEqual(game.lastShot, { playerId: amy.id, x, y, hit: true, sunk: null });
			const theirs = game.boards.find((b) => b.playerId === ben.id).board;
			assert.equal(theirs[y][x].fired, true);
			assert.notEqual(theirs[y][x].ship, null, 'a hit shows the ship on that square');
			assert.equal((await storedGame(id)).boards[1][y][x].fired, true);
		});

		test('201 for a miss', async () => {
			const id = await startGame(amy, ben);
			const [x, y] = squares((await storedGame(id)).boards[1], false)[0]; // empty water
			const res = await shoot(amy, id, x, y);
			assert.equal(res.status, 201);
			assert.deepEqual((await res.json()).shot, { x, y, hit: false, sunk: null });
		});

		test('409 for a square that was already fired at', async () => {
			const id = await startGame(amy, ben);
			const stored = await storedGame(id);
			const [x, y] = squares(stored.boards[1], false)[0];
			const [bx, by] = squares(stored.boards[0], false)[0];
			await shoot(amy, id, x, y);
			await shoot(ben, id, bx, by);
			const again = await shoot(amy, id, x, y);
			assert.equal(again.status, 409);
		});

		test('sinking a ship names it, and both players see it', async () => {
			const id = await startGame(amy, ben);
			const stored = await storedGame(id);
			const destroyer = squares(stored.boards[1]).filter(([x, y]) => stored.boards[1][y][x].ship === 'destroyer');
			const water = squares(stored.boards[0], false);
			let last;
			for (const [i, [x, y]] of destroyer.entries()) {
				last = await (await shoot(amy, id, x, y)).json();
				if (i < destroyer.length - 1) await shoot(ben, id, ...water[i]);
			}
			assert.equal(last.shot.sunk, 'destroyer');
			assert.deepEqual(last.game.boards.find((b) => b.playerId === ben.id).sunk, ['destroyer']);
			const forBen = (await (await request('GET', `/api/games/${id}`, { token: ben.token })).json()).game;
			assert.deepEqual(forBen.boards.find((b) => b.playerId === ben.id).sunk, ['destroyer']);
		});

		describe('a game played to the end', () => {
			let id;
			let lastShot;

			before(async () => {
				id = await startGame(amy, ben);
				const stored = await storedGame(id);
				const targets = squares(stored.boards[1]); // all 17 of Ben's ship squares
				const water = squares(stored.boards[0], false); // Ben only ever misses
				for (const [i, [x, y]] of targets.entries()) {
					lastShot = await shoot(amy, id, x, y);
					if (i < targets.length - 1) await shoot(ben, id, ...water[i]);
				}
			});

			test('the last shot finishes the game, with the shooter as the winner', async () => {
				assert.equal(lastShot.status, 201);
				const { game } = await lastShot.json();
				assert.equal(game.status, 'finished');
				assert.equal(game.winner, amy.id);
				assert.equal(game.turn, null);
			});

			test('nobody can shoot in a finished game', async () => {
				const stored = await storedGame(id);
				const [x, y] = squares(stored.boards[0], false).at(-1);
				assert.equal((await shoot(ben, id, x, y)).status, 409);
				const [ax, ay] = squares(stored.boards[1], false)[0];
				assert.equal((await shoot(amy, id, ax, ay)).status, 409);
			});

			test('a logged-out visitor can see a finished game', async () => {
				const res = await request('GET', `/api/games/${id}`);
				assert.equal(res.status, 200);
				const { game } = await res.json();
				assert.equal(game.status, 'finished');
				assert.equal(game.winner, amy.id);
			});
		});
	});
});
