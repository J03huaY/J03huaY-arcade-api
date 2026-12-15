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


