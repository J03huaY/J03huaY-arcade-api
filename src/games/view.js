import { FLEET } from '@firefly13/arcade-core';

// A game document in the "games" collection looks like this:
//   {
//     _id: ObjectId,
//     status: 'waiting' | 'playing' | 'finished',
//     players: [                          // 1 player while waiting, 2 after someone joins
//       { userId: ObjectId, username: 'amy_1' },   // index 0: created the game, shoots first
//       { userId: ObjectId, username: 'ben_2' }    // index 1: joined
//     ],
//     boards: [board0, board1],           // both made with createRandomBoard when the game is
//                                         // created; boards[i] belongs to players[i]
//     turn: 0 | 1 | null,                 // index of the player who shoots next (null unless playing)
//     winner: 0 | 1 | null,               // index of the winner (null until finished)
//     lastShot: { player: 0 | 1, x, y, hit: boolean, sunk: 'cruiser' | null } | null,
//     createdAt: Date
//   }
// Indexes (0 or 1) keep the game logic simple. The functions below turn them into
// player ids (strings) for the API's responses.


/**
 * The version of a board an opponent is allowed to see: squares that were fired at
 * keep their real { ship, fired }, and every square that was NOT fired at becomes
 * { ship: null, fired: false }, so unhit ships never leave the server.
 * A sunk ship stays fully visible, because all of its squares were fired at.
 * Returns a new board.
 * @param {Array<Array<{ ship: string | null, fired: boolean }>>} board
 * @returns {Array<Array<{ ship: string | null, fired: boolean }>>}
 */
export function hideShips(board) {
	const next = board.map((row) => row.map((cell) => (cell.fired === true) ? {...cell} : { ship: null, fired: false }));
	return next;
}

/**
 * The names of the ships on this board that are sunk (every one of their squares fired at),
 * in FLEET order.
 * @param {Array<Array<{ ship: string | null, fired: boolean }>>} board
 * @returns {string[]}
 */
export function sunkShips(board) {
	let sunks = [];
	for (const ship of FLEET) {
		const sunk = board.flat().filter((cell) => cell.ship === ship.name).every(cell => cell.fired == true);
		const valid = board.flat().filter((cell) => cell.ship === ship.name).length > 0;
		if (sunk && valid) {
			sunks.push(ship.name);
		}
	}
	return sunks;
}

/**
 * Which player in the game this user is: 0, 1, or -1 if they are not in it
 * (or if userId is null/undefined, for a logged-out visitor).
 * userId may be an ObjectId or a string; they are compared as strings.
 * @param {object} game
 * @param {import('mongodb').ObjectId | string | null | undefined} userId
 * @returns {0 | 1 | -1}
 */
export function playerIndex(game, userId) {
	if (userId === undefined || userId === null) {
		return -1;
	} 
	return game.players.findIndex((player) => player.userId.toString() === userId.toString());
	

}

function playerIdAt(game, index) {
	if (index === null) return null;
	return game.players[index].userId.toString();
}


/**
 * Turns a game document (the shape at the top of this file) into what
 * GET /api/games/:id (and the other game routes) send back, as seen by viewerId.
 * The viewer's own board is sent as it is; every other board goes through hideShips.
 * A logged-out visitor or someone not in the game sees every board hidden.
 *
 * Input:  game is the document as stored, so game.turn, game.winner and
 *         game.lastShot.player are indexes (0 | 1 | null).
 * Returns (the API's shape, where every player is named by their id string):
 *   {
 *     id: string,                         // game._id as a string
 *     status: 'waiting' | 'playing' | 'finished',
 *     players: [{ id: string, username: string }],
 *     turn: string | null,                // from the index game.turn: the id of the player who shoots next
 *     winner: string | null,              // from the index game.winner: the id of the winner
 *     boards: [{ playerId: string, board, sunk: string[] }],   // one per player in `players`
 *     lastShot: { playerId: string, x, y, hit, sunk } | null,  // playerId from the index game.lastShot.player
 *     createdAt: Date
 *   }
 * @param {object} game  the game document from the database
 * @param {import('mongodb').ObjectId | string | null | undefined} viewerId
 * @returns {object}  the shape above
 */
export function gameView(game, viewerId) {
	const me = playerIndex(game, viewerId);
	return {
		...gameSummary(game),
		boards: game.players.map((p, i) => ({
			playerId: p.userId.toString(),
			board: (i === me) ? game.boards[i] : hideShips(game.boards[i]),
			sunk: sunkShips(game.boards[i])
		})),
		lastShot: (game.lastShot === null) ? null : 
		{	playerId: playerIdAt(game, game.lastShot.player),
			x: game.lastShot.x,
			y: game.lastShot.y, 
			hit: game.lastShot.hit, 
			sunk: game.lastShot.sunk}                      
	  }
}

/**
 * The short version of a game for GET /api/games: no boards at all.
 * Takes the stored game document and returns the same fields as gameView, turned
 * into ids the same way (turn and winner become id strings or null):
 *   { id, status, players: [{ id, username }], turn, winner, createdAt }
 * @param {object} game  the game document from the database
 * @returns {object}  the shape above
 */
export function gameSummary(game) {
	return {
		id: game._id.toString(),                                
		status: game.status,                           
		players: game.players.map((p) => ({ id: p.userId.toString(), username: p.username})),  
		turn: playerIdAt(game, game.turn),                          
		winner: playerIdAt(game, game.winner),                       
		createdAt: game.createdAt                           
	  }
}
