import { Hono } from 'hono';
import { createRandomBoard, isGameComplete, isValidShot, updateBoard } from '@firefly13/arcade-core';
import { optionalUser, requireUser } from '../auth/middleware.js';
import { getDb } from '../db.js';
import { gameSummary, gameView, playerIndex, sunkShips } from '../games/view.js';
import { isValidGameId, validateShot } from '../games/validate.js';
import { ObjectId } from 'mongodb';

// Mounted under /api/games in app.js:
//   app.route('/api/games', games);
//
// The game document and the response shapes are described in ../games/view.js.
// Every game in a response goes through gameView(game, viewerId) or gameSummary(game),
// so the opponent's unhit ships never leave the server.
// Turn the :id from the URL into an ObjectId with new ObjectId(id) (import it from 'mongodb'),
// but only after isValidGameId(id) said yes.

export const games = new Hono();

games.get('/', requireUser, async(c) => {
    const user = c.get('user');
    const mine = await getDb().collection('games')
	.find({'players.userId': user._id})
	.sort({ createdAt: -1 })   
	.toArray();
    const waiting = await getDb().collection('games')
	.find({'status': 'waiting', 'players.userId': { $ne: user._id }})
	.sort({ createdAt: -1 })  
	.toArray();
    return c.json({
        waiting: waiting.map(gameSummary),
        mine: mine.map(gameSummary)
    }, 200);
})

games.post('/', requireUser, async(c) => {
    const user = c.get('user');
    const game = {
        status: 'waiting',
        players: [{ userId: user._id, username: user.username }],
        boards: [createRandomBoard(), createRandomBoard()],
        turn: null,
        winner: null,
        lastShot: null,
        createdAt: new Date()
    }
    const result = await getDb().collection('games').insertOne(game);
    game._id = result.insertedId;
    return c.json({game: gameView(game, user._id)}, 201);
})

games.get('/:id', optionalUser, async(c) => {
    const id = c.req.param('id'); 
    if (!isValidGameId(id)) return c.json({ error: 'not a valid game id' }, 400);
    const game = await getDb().collection('games').findOne({ _id: new ObjectId(id)});
    if (!game) return c.json({ error: 'not found' }, 404);
    const user = c.get('user');
    if (user === null && game.status !== 'finished') return c.json({ error: 'not available for watching' }, 401);
    return c.json({ game: gameView(game, user?._id)}, 200);
})

games.post('/:id/players', requireUser, async(c) => {
    const id = c.req.param('id'); 
    if (!isValidGameId(id)) return c.json({ error: 'not a valid game id' }, 400);
    const game = await getDb().collection('games').findOne({ _id: new ObjectId(id)});
    if (!game) return c.json({ error: 'not found' }, 404);
    const user = c.get('user');
    if (playerIndex(game, user._id) !== -1 || game.status !== 'waiting') return c.json({ error: 'cannot join' }, 409);
    const result = await getDb().collection('games').updateOne(
        { _id: game._id, status: 'waiting' },        
        { $set: { players: [...game.players, { userId: user._id, username: user.username }],
                  status: 'playing',
                  turn: 0 } }  
    );
    if (result.matchedCount === 0) return c.json({ error: 'cannot join' }, 409);


    const updated = await getDb().collection('games').findOne({ _id: game._id });
    return c.json({ game: gameView(updated, user._id) }, 201);
})


//   - updateBoard the opponent's board, then work out:
//       hit:  the square has a ship
//       sunk: the ship's name if this shot sank it, otherwise null
//       if isGameComplete: status 'finished', winner = this player, turn null
//       otherwise:         turn = the other player
//     save boards, turn, status, winner and lastShot
//   - 201 { shot: { x, y, hit, sunk }, game: gameView(updatedGame, user._id) }
games.post('/:id/shots', requireUser, async (c) => {
	const user = c.get('user');
	const id = c.req.param('id');
	if (!isValidGameId(id)) return c.json({ error: 'not a valid game id' }, 400);
    let body;
    try {
	    body = await c.req.json();
    } catch {
	    return c.json({ error: 'Request body must be JSON' }, 400);
    }
	
    const result = validateShot(body);
    if (!result.ok) {
        return c.json({ error: 'Invalid input', fields: result.errors }, 400);
    }

    const found = await getDb().collection('games').findOne( {_id: new ObjectId(id)} );
    if (!found) {
        return c.json({ error: 'Cant find this game' }, 404);
    }
    
    const me = playerIndex(found, user._id);   
        if (me === -1) return c.json({ error: 'Not a player in this game' }, 403);

    if (found.status !== 'playing') return c.json({ error: 'This game is not being played' }, 409);
    if (found.turn !== me) return c.json({ error: 'not your turn' }, 409);
   
	
    const opponent = 1 - me;
    const oppBoard = found.boards[opponent];
    const valid = isValidShot(oppBoard, result.value.x, result.value.y);
    if (!valid) return c.json({ error: 'This pos is fired' }, 409);

    const { x, y } = result.value
    const newBoard = updateBoard(oppBoard, x, y);
    const shipName = newBoard[y][x].ship;
    let sunk = null;
    const hit = shipName !== null;
    if (hit) {
        sunk = (sunkShips(newBoard).includes(shipName)) ? shipName : null;
    }
    const newGame = {
        boards: found.boards.map((board, i) => (i === opponent) ? newBoard : board),
        status: isGameComplete(newBoard) ? 'finished' : 'playing',
        turn: isGameComplete(newBoard) ? null : opponent,
        winner: isGameComplete(newBoard) ? me : null,
        lastShot: { player: me, x, y, hit, sunk }
    }

    const store = await getDb().collection('games').updateOne(
        { _id: found._id },        
        { $set: { boards: newGame.boards,
                  status: newGame.status,
                  turn: newGame.turn,
                  winner: newGame.winner,
                  lastShot: newGame.lastShot} }  
    );

    const updated = await getDb().collection('games').findOne({ _id: found._id });
    return c.json({
        shot: { x, y, hit, sunk },
        game: gameView(updated, user._id)
    }, 201);

});