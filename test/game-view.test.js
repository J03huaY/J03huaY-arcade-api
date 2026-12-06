import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { gameSummary, gameView, hideShips, playerIndex, sunkShips } from '../src/games/view.js';

/** A 10x10 board with no ships and no shots. */
function emptyBoard() {
	return Array.from({ length: 10 }, () =>
		Array.from({ length: 10 }, () => ({ ship: null, fired: false }))
	);
}

/** Puts a ship on a copy of the board, starting at (x, y), going right. */
function place(board, name, size, x, y) {
	const next = board.map((row) => row.map((cell) => ({ ...cell })));
	for (let i = 0; i < size; i++) next[y][x + i].ship = name;
	return next;
}

/** Marks squares as fired on a copy of the board. */
function fire(board, ...squares) {
	const next = board.map((row) => row.map((cell) => ({ ...cell })));
	for (const [x, y] of squares) next[y][x].fired = true;
	return next;
}

const copyOf = (value) => structuredClone(value);
/** How many squares show a ship that was NOT fired at. */
const visibleUnhitShips = (board) => board.flat().filter((c) => c.ship !== null && !c.fired).length;

// Amy's board: a destroyer at (0,0)-(1,0) and a cruiser at (0,2)-(2,2).
const amyBoard = place(place(emptyBoard(), 'destroyer', 2, 0, 0), 'cruiser', 3, 0, 2);
// Ben's board: a destroyer at (5,5)-(6,5), sunk, and a submarine at (0,9)-(2,9), hit once.
// Plus one miss at (9,0).
const benBoard = fire(
	place(place(emptyBoard(), 'destroyer', 2, 5, 5), 'submarine', 3, 0, 9),
	[5, 5],
	[6, 5],
	[0, 9],
	[9, 0]
);

const amy = new ObjectId();
const ben = new ObjectId();
const game = {
	_id: new ObjectId(),
	status: 'playing',
	players: [
		{ userId: amy, username: 'amy_1' },
		{ userId: ben, username: 'ben_2' }
	],
	boards: [amyBoard, benBoard],
	turn: 1,
	winner: null,
	lastShot: { player: 0, x: 0, y: 9, hit: true, sunk: null },
	createdAt: new Date('2026-12-05T10:00:00Z')
};

// hideShips

test('hideShips: removes every ship square that was not fired at', () => {
	const hidden = hideShips(amyBoard);
	assert.equal(visibleUnhitShips(hidden), 0);
	assert.deepEqual(hidden, emptyBoard());
});

test('hideShips: keeps hits, misses and sunk ships', () => {
	const hidden = hideShips(benBoard);
	assert.deepEqual(hidden[5][5], { ship: 'destroyer', fired: true }); // sunk
	assert.deepEqual(hidden[5][6], { ship: 'destroyer', fired: true }); // sunk
	assert.deepEqual(hidden[9][0], { ship: 'submarine', fired: true }); // hit
	assert.deepEqual(hidden[0][9], { ship: null, fired: true }); // miss
	assert.deepEqual(hidden[9][1], { ship: null, fired: false }); // unhit submarine square
	assert.deepEqual(hidden[9][2], { ship: null, fired: false }); // unhit submarine square
});

test('hideShips: returns a new board and leaves the old one alone', () => {
	const before = copyOf(benBoard);
	const hidden = hideShips(benBoard);
	assert.notEqual(hidden, benBoard);
	assert.deepEqual(benBoard, before);
});

// sunkShips

test('sunkShips: no ships are sunk on a fresh board', () => {
	assert.deepEqual(sunkShips(amyBoard), []);
});

test('sunkShips: lists ships whose squares were all fired at, but not ones only hit', () => {
	assert.deepEqual(sunkShips(benBoard), ['destroyer']);
});

test('sunkShips: lists ships in FLEET order', () => {
	const allSunk = fire(amyBoard, [0, 0], [1, 0], [0, 2], [1, 2], [2, 2]);
	assert.deepEqual(sunkShips(allSunk), ['cruiser', 'destroyer']);
});

// playerIndex

test('playerIndex: 0 for the creator and 1 for the player who joined', () => {
	assert.equal(playerIndex(game, amy), 0);
	assert.equal(playerIndex(game, ben), 1);
});

test('playerIndex: works with an id as a string too', () => {
	assert.equal(playerIndex(game, ben.toString()), 1);
});

test('playerIndex: -1 for someone not in the game, or nobody', () => {
	assert.equal(playerIndex(game, new ObjectId()), -1);
	assert.equal(playerIndex(game, null), -1);
	assert.equal(playerIndex(game, undefined), -1);
});

test('playerIndex: works while only one player has joined', () => {
	const waiting = { ...game, players: [game.players[0]] };
	assert.equal(playerIndex(waiting, amy), 0);
	assert.equal(playerIndex(waiting, ben), -1);
});

// gameView

test('gameView: has exactly the documented fields', () => {
	assert.deepEqual(Object.keys(gameView(game, amy)).sort(), [
		'boards',
		'createdAt',
		'id',
		'lastShot',
		'players',
		'status',
		'turn',
		'winner'
	]);
});

test('gameView: turns ids and indexes into player id strings', () => {
	const view = gameView(game, amy);
	assert.equal(view.id, game._id.toString());
	assert.equal(view.status, 'playing');
	assert.deepEqual(view.players, [
		{ id: amy.toString(), username: 'amy_1' },
		{ id: ben.toString(), username: 'ben_2' }
	]);
	assert.equal(view.turn, ben.toString()); // turn: 1 is Ben
	assert.equal(view.winner, null);
	assert.deepEqual(view.lastShot, { playerId: amy.toString(), x: 0, y: 9, hit: true, sunk: null });
});

test('gameView: the viewer sees their own board in full', () => {
	const view = gameView(game, amy);
	assert.equal(view.boards[0].playerId, amy.toString());
	assert.deepEqual(view.boards[0].board, amyBoard);
});

test('gameView: the viewer sees the opponent board with unhit ships removed', () => {
	const view = gameView(game, amy);
	assert.equal(view.boards[1].playerId, ben.toString());
	assert.deepEqual(view.boards[1].board, hideShips(benBoard));
	assert.equal(visibleUnhitShips(view.boards[1].board), 0);
});

test('gameView: the other player gets the mirror image', () => {
	const view = gameView(game, ben);
	assert.deepEqual(view.boards[0].board, hideShips(amyBoard));
	assert.deepEqual(view.boards[1].board, benBoard);
});

test('gameView: someone not in the game, or nobody, sees every board hidden', () => {
	for (const viewer of [new ObjectId(), null, undefined]) {
		const view = gameView(game, viewer);
		assert.equal(visibleUnhitShips(view.boards[0].board), 0);
		assert.equal(visibleUnhitShips(view.boards[1].board), 0);
	}
});

test('gameView: each board lists its sunk ships', () => {
	const view = gameView(game, amy);
	assert.deepEqual(view.boards[0].sunk, []);
	assert.deepEqual(view.boards[1].sunk, ['destroyer']);
});

test('gameView: a waiting game has one player and one board', () => {
	const waiting = {
		...game,
		status: 'waiting',
		players: [game.players[0]],
		turn: null,
		lastShot: null
	};
	const view = gameView(waiting, amy);
	assert.equal(view.players.length, 1);
	assert.equal(view.boards.length, 1);
	assert.equal(view.turn, null);
	assert.equal(view.lastShot, null);
});

test('gameView: a finished game names the winner', () => {
	const finished = { ...game, status: 'finished', turn: null, winner: 0 };
	const view = gameView(finished, null);
	assert.equal(view.winner, amy.toString());
	assert.equal(view.turn, null);
});

test('gameView: the JSON never contains an unhit ship of the opponent', () => {
	const text = JSON.stringify(gameView(game, amy));
	// Ben's submarine was hit once; its other two squares must not appear anywhere.
	const submarineSquares = text.match(/"submarine"/g) ?? [];
	assert.equal(submarineSquares.length, 1);
});

test('gameView: does not change the game it is given', () => {
	const before = JSON.stringify(game);
	gameView(game, amy);
	assert.equal(JSON.stringify(game), before);
});

// gameSummary

test('gameSummary: has no boards, only the list fields', () => {
	const summary = gameSummary(game);
	assert.deepEqual(summary, {
		id: game._id.toString(),
		status: 'playing',
		players: [
			{ id: amy.toString(), username: 'amy_1' },
			{ id: ben.toString(), username: 'ben_2' }
		],
		turn: ben.toString(),
		winner: null,
		createdAt: game.createdAt
	});
	assert.ok(!JSON.stringify(summary).includes('fired'));
});
