// Live Liar's Dice rooms, kept in memory and shared by the HTTP routes and the WebSocket handlers.
// A room looks like this:
//  {
//      gameId: gameId, 
//      status: 'playing', // could be 'waiting', 'finished'
//      players: player[],
//      turn: userId, // whose turn now
//      prevBid: { quantity, face, by }, // the last bid (by = userId); null at the start of a round
//      winner: userId / null,
//   }
// A player:
//   {
//       userId,
//       username,
//       dice: dice[],
//       ws: ws,
//       status: 'online', // could be 'disconnected'
//   }


import { ObjectId } from 'mongodb';
import { getDb } from './db.js';

export const MAX_PLAYERS = 6;
export const MIN_PLAYERS = 3;
export const DICE_PER_PLAYER = 5;
export const rooms = new Map();

/**
 * What one player is allowed to see: everyone's name, connection and dice COUNT,
 * but only their own dice values. Never includes ws.
 */
export function generateView(room, viewerId) {
    // find yourself
    const me = room.players.find((p) => p.userId === viewerId);

    return {
        gameId: room.gameId,
        status: room.status,
        turn: room.turn,
        prevBid: room.prevBid,
        winner: room.winner,
        lastReveal: room.lastReveal ?? null,
        players: room.players.map((p) => ({
            userId: p.userId,
            username: p.username,
            diceCount: p.dice.length,        
            status: p.status
        })),
        myDice: me?.dice ?? [],               
    };
}

/**
 * Sends every connected player in the room their own view.
 */
export function sendView(room) {
    for (const p of room.players) {
        if (p.ws === null) continue;        
        p.ws.send(JSON.stringify({ type: 'state', payload: generateView(room, p.userId) }));
    }
}

/**
 * Can this player take a turn? They need dice left and an open connection.
 */
export function canPlay(p) {
    return p.dice.length > 0 && p.status === 'online';
}

/**
 * Pass the turn to the next player who can play, skipping players who are out or offline.
 */
export function nextPlayer(room) {
    const n = room.players.length;
    const i = room.players.findIndex((p) => p.userId === room.turn);
    // try each player at most once, so this can never loop forever
    for (let step = 1; step <= n; step++) {
        const next = room.players[(i + step) % n];
        if (canPlay(next)) {
            room.turn = next.userId;
            return;
        }
    }
}

/**
 * The game needs at least 2 players who can play. If fewer are left, finish it.
 * Returns true if the game is now finished.
 */
export function endIfTooFew(room) {
    const alive = room.players.filter((p) => p.dice.length > 0);   
    const active = alive.filter((p) => p.status === 'online');     
    let winner;
    if (alive.length === 1) winner = alive[0].userId;            // normal end: the last player holding dice wins
    else if (active.length < 2) winner = active.length === 1 ? active[0].userId : null;        // the others left: the one still here wins (nobody left -> null)
    else return false;                               // enough players, keep going
    room.status = 'finished';
    room.winner = winner;
    room.turn = null;
    // save game since games end here
    saveGame(room).catch((err) => console.error('Could not save the game', err));
    return true;
}


/**
 * Saves a finished game to MongoDB, so restarting the API does not lose it.
 * Collection liarsdice_games; user ids are ObjectIds, like in users and the Battleship games.
 */
export async function saveGame(room) {
    await getDb().collection('liarsdice_games').insertOne({
        gameId: room.gameId,
        players: room.players.map((p) => ({ userId: new ObjectId(p.userId), username: p.username })),
        winner: room.winner === null ? null : new ObjectId(room.winner),     
        finishedAt: new Date()     
    });
}