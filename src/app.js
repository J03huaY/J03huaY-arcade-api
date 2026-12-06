import { Hono } from 'hono';
import { auth } from './routes/auth.js';
import { games } from './routes/games.js';


export const app = new Hono();

//   Answers 200 with { ok: true }, so you (and Render) can check the API is up.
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


