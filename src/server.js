// Starts the API: connect to MongoDB first, then listen for requests.
// The routes live in app.js so the tests can use them without a database or a port.
import { serve } from '@hono/node-server';
import { app } from './app.js';
import { connectDb } from './db.js';

const { MONGODB_URI, DB_NAME = 'arcade', PORT = '3000' } = process.env;

if (!MONGODB_URI) {
	console.error('MONGODB_URI is not set. Copy .env.example to .env and fill it in.');
	process.exit(1);
}

await connectDb(MONGODB_URI, DB_NAME);

serve({ fetch: app.fetch, port: Number(PORT) }, (info) => {
	console.log(`API listening on http://localhost:${info.port}`);
});
