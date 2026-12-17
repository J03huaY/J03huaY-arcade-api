// Live Liar's Dice rooms, kept in memory and shared by the HTTP routes and the WebSocket handlers.
// A room looks like this:
//  {
//      gameId: gameId, 
//      status: 'playing', // could be 'waiting', 'finished'
//      players: player[],
//      turn: userId, // whose turn now
//      prevBid: { quantity, face, by }, // the last bid (by = userId); null at the start of a round
//      winner: userId,
//   }
// A player:
//   {
//       userId,
//       username,
//       dice: dice[],
//       ws: ws,
//       status: 'online', // could be 'disconnected'
//   }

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
 * Update the room for the next turn
 */
export function nextPlayer(room) {
    const n = room.players.length;
    let i = room.players.findIndex((p) => p.userId === room.turn);
    i = (i + 1) % n; // in case it is the last one
    
    while (room.players[i].dice.length === 0) i = (i + 1) % n;
    room.turn = room.players[i].userId;

}
