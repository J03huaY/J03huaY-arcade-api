// Starts the API: connect to MongoDB first, then listen for requests.
// The routes live in app.js so the tests can use them without a database or a port.
import { serve } from '@hono/node-server';
import { app } from './app.js';
import { connectDb, ensureIndexes } from './db.js';
import { WebSocketServer } from 'ws';


const { MONGODB_URI, DB_NAME = 'arcade', PORT = '3000' } = process.env;

if (!MONGODB_URI) {
	console.error('MONGODB_URI is not set. Copy .env.example to .env and fill it in.');
	process.exit(1);
}

const db = await connectDb(MONGODB_URI, DB_NAME);
await ensureIndexes(db);

const wss = new WebSocketServer({ noServer: true });
  
serve({ fetch: app.fetch, port: Number(PORT), websocket: { server: wss } }, (info) => {
		console.log(`API listening on http://localhost:${info.port}`);  
})	


