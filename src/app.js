import { Hono } from 'hono';
import { auth } from './routes/auth.js';
import { games } from './routes/games.js';
import { upgradeWebSocket } from '@hono/node-server'
import { verifyTicket } from './auth/tickets.js';
import { liarsDice } from './routes/liarsDice.js';
import { MAX_PLAYERS, rooms, generateView, sendView, MIN_PLAYERS, DICE_PER_PLAYER, nextPlayer, endIfTooFew, canPlay } from './rooms.js';
import { rollDice, isHigherBid, resolveChallenge } from '@firefly13/arcade-core';

export const app = new Hono();

let map = new Map();

// Answers 200 { ok: true }, so Render (or anyone) can check the API is up.
app.get('/api/health', (c) => {
    return c.json({ok:true}, 200);
})

app.route('/api/auth', auth);

app.route('/api/games', games);

app.route('/api/liarsdice', liarsDice);

app.notFound((c) => {
    return c.json({error: 'Not found' }, 404);
})

app.onError((err, c) => {
    console.error(err);
    return c.json({error: 'Something went wrong' }, 500);
})

app.get(
    '/ws',
    upgradeWebSocket(() => ({
        onMessage(event, ws){
            let msg;
            try {
                msg = JSON.parse(event.data);
            } catch {
                ws.send(JSON.stringify({ type: 'error', payload: { message: 'Cannot parse the message' } }));
                return;
            }
            if (typeof msg !== 'object' || msg === null) {
                ws.send(JSON.stringify({ type: 'error', payload: { message: 'Not an object' } }));
                return;
            }
            if (msg.type === 'join') {
                const ticket = msg.payload?.ticket ?? '';
                let data;
                let gameId;
                try {
                    data = verifyTicket(ticket);
                } catch {
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'Cannot verify the ticket' } }));
                    return;
                }
                if (!map.has(ws)) {
                    gameId = msg.payload?.gameId;

                    // did not find the game
                    if (!rooms.has(gameId)) {
                        ws.send(JSON.stringify({ type: 'error', payload: { message: 'Cannot find this game' } }));
                        return;
                    }
                    const room = rooms.get(gameId);
                    const existing = room.players.find((p) => p.userId === data.userId);
                    if (existing) {
                        existing.ws?.close();
                        existing.ws = ws;
                        existing.status = 'online';
                    } else {
                        if (room.status === 'playing' || room.status === 'finished') {
                            ws.send(JSON.stringify({ type: 'error', payload: { message: 'Cannot join a playing game.' } }));
                            return;
                        }
                        if (room.players.length >= MAX_PLAYERS) {
                            ws.send(JSON.stringify({ type: 'error', payload: { message: 'This room is full!' } }));
                            return;
                        }
                        room.players.push({userId: data.userId, username: data.username, dice: [], ws: ws, status: 'online'});
                    }
                    map.set(ws, { userId: data.userId, username: data.username, gameId });
                    sendView(room);
                    return;
                }
                // duplicate joins
                ws.send(JSON.stringify({ type: 'error', payload: { message: 'Duplicate join' } }));
                return;
            }
            if (msg.type === 'start') {
                const info = map.get(ws);
                if (info === undefined) {
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'The connection does not exist' } }));        
                    return;
                }
                const room = rooms.get(info.gameId);
                if (room === undefined) {
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'The room does not exist' } }));          
                    return;
                }
            
                if (room.status !== 'waiting') {
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'This game cannot be joined now' } }));         
                    return;
                }
                const online = room.players.filter((p) => p.status === 'online');
                if (online.length < MIN_PLAYERS) {
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'Not enough players' } }));        
                    return;
                }
            
                room.players = online;
                for (const p of room.players) {
                    p.dice = rollDice(DICE_PER_PLAYER, Math.random);
                }
                room.status = 'playing';
                room.turn = room.players[0].userId;  
                room.prevBid = null;
                // notify everyone
                sendView(room);
                return;
            }
            if (msg.type === 'bid') {
                
                const info = map.get(ws);
                if (info === undefined) {
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'The connection does not exist' } }));        
                    return;
                }
                const room = rooms.get(info.gameId);
                if (room === undefined) {
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'The room does not exist' } }));          
                    return;
                }
        
                if (room.status !== 'playing') {          
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'The game is not going on' } }));
                    return;
                }
                if (room.turn !== info.userId) {       
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'Not your turn yet' } }));
                    return;
                }
                const bid = { quantity: msg.payload?.quantity, face: msg.payload?.face };
                if (!isHigherBid(bid, room.prevBid)) {       
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'Not high enough to make a bid' } }));
                    return;
                }
            
                room.prevBid = { quantity: bid.quantity, face: bid.face, by: info.userId };
                nextPlayer(room);
            
                sendView(room);
                return;
            }
            if (msg.type === 'challenge') {
                const info = map.get(ws);
                if (info === undefined) {
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'The connection does not exist' } }));        
                    return;
                }
                const room = rooms.get(info.gameId);
                if (room === undefined) {
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'The room does not exist' } }));          
                    return;
                }
                if (room.status !== 'playing') {          
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'The game is not going on' } }));
                    return;
                }
                if (room.prevBid === null) {
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'No previous bid yet' } }));
                    return;
                }
                if (room.turn !== info.userId) {       
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'Not your turn yet' } }));
                    return;
                }
                const allDice = room.players.flatMap((p) => p.dice);
                const { realCount, valid } = resolveChallenge(room.prevBid, allDice);   
                const loserId = valid ? info.userId : room.prevBid.by;   
                // record everyone's dice before changes
                room.lastReveal = {
                    bid: room.prevBid,
                    challenger: info.userId,
                    realCount,
                    valid,
                    loser: loserId,
                    dice: room.players.map((p) => ({ userId: p.userId, dice: [...p.dice] }))
                };

                
                const loser = room.players.find((p) => p.userId === loserId);
                loser.dice.pop();

                // is the game over?
                const alive = room.players.filter((p) => p.dice.length > 0);
                
                if (!endIfTooFew(room)) {
                    for (const p of alive) p.dice = rollDice(p.dice.length);   
                    room.prevBid = null;
                    room.turn = loserId;
                    if (!canPlay(loser)) nextPlayer(room);   // the loser starts, unless they are out or offline
                }

                sendView(room);
                return; 

            }

            ws.send(JSON.stringify({ type: 'error', payload: { message: 'Invalid message type' } }));
        },
        onClose(event, ws) {
            const info = map.get(ws);
            if (info === undefined) return;
            map.delete(ws);
            if (!rooms.has(info.gameId)) {
                return;
            }
            const room = rooms.get(info.gameId);
            const existing = room.players.find((p) => p.userId === info.userId);
            if (!existing) {
                return;
            }
            if (existing && existing.ws === ws) {
                existing.status = 'disconnected';
                existing.ws = null;
                if (room.status === 'playing') {
                    const ended = endIfTooFew(room);

                    if (!ended && room.turn === existing.userId) nextPlayer(room);
                }
            }
            
            sendView(room);
        },
    }))
)
