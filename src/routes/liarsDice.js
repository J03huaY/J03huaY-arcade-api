// Liar's Dice HTTP routes, mounted under /api/liarsdice in app.js.
import { Hono } from 'hono';
import { requireUser } from '../auth/middleware.js';
import { rooms } from '../rooms.js';
import {randomUUID} from 'node:crypto';

export const liarsDice = new Hono();

liarsDice.post('/', requireUser, async(c) => {
    const user = c.get('user');
    const player = {
        userId : user._id.toString(),
        username: user.username,
        dice: [],
        ws: null,
        status: 'disconnected'
    }
    let gameId = randomUUID();
    if (rooms.has(gameId)) gameId = randomUUID();    
    const newRoom = {
        gameId : gameId,
        status: 'waiting',
        players: [player],
        turn : null,
        prevBid : null,
        winner: null
    }
    rooms.set(gameId, newRoom);
    return c.json({ gameId}, 201);
})

/**
 * Can the logged-in user open this room?
 *   404: no such room
 *   409: the game has started (or ended) and this user is not one of its players
 *   200: { status }. Players can always come back, so reconnecting still works.
 */
liarsDice.get('/:id', requireUser, (c) => {
    const room = rooms.get(c.req.param('id'));
    // '==' for both null and undefined
    if (room == null) return c.json({ error: 'Game not found' }, 404);

    const userId = c.get('user')._id.toString();   // rooms keep ids as strings
    const isPlayer = room.players.some((p) => p.userId === userId);
    if (!isPlayer && room.status !== 'waiting') return c.json({ error: 'This game has already started' }, 409);

    return c.json({ status: room.status }, 200);
});

