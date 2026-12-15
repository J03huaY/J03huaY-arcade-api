import { Hono } from 'hono';
import { auth } from './routes/auth.js';
import { games } from './routes/games.js';
import { upgradeWebSocket } from '@hono/node-server'
import { verifyTicket } from './auth/tickets.js';

export const app = new Hono();

let map = new Map();

// Answers 200 { ok: true }, so Render (or anyone) can check the API is up.
app.get('/api/health', (c) => {
    return c.json({ok:true}, 200);
})

app.route('/api/auth', auth);

app.route('/api/games', games);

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
                try {
                    data = verifyTicket(ticket);
                } catch {
                    ws.send(JSON.stringify({ type: 'error', payload: { message: 'Cannot verify the ticket' } }));
                    return;
                }
                if (!map.has(ws)) {
                    map.set(ws, data);
                    ws.send(JSON.stringify({ type: 'response', payload: { message: 'Received join message' } }));
                    return;
                }
                // duplicate joins
                ws.send(JSON.stringify({ type: 'error', payload: { message: 'Duplicate join' } }));
                return;
            }
            ws.send(JSON.stringify({ type: 'error', payload: { message: 'Invalid message type' } }));
        },
        onClose(event, ws) { 
            map.delete(ws); 
        },
    }))
  )
  
  




