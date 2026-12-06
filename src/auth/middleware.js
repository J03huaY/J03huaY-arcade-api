// Middleware runs before a route's handler. Put it in front of any route that needs a
// logged-in user:
//
//   auth.get('/me', requireUser, (c) => { const user = c.get('user'); ... });

import { findUserBySession } from './sessions.js';
import { getDb } from '../db.js'


/**
 * Reads the "Authorization: Bearer <token>" header and finds the user for that token.
 *   - no header, a header that does not start with "Bearer ", or a token with no
 *     live session: answer 401 with { error: 'Not logged in' } and stop
 *     (do not call next()).
 *   - otherwise: c.set('user', theUserDocument), c.set('token', token), then await next().
 * Get the database with getDb() from ../db.js.
 * @param {import('hono').Context} c
 * @param {() => Promise<void>} next
 */
export async function requireUser(c, next) {
	
	const auth = c.req.header('Authorization') ?? '';
	
	if (!auth.startsWith('Bearer ')) {
		return c.json({ error: 'Not logged in' }, 401);
	}
	const token = auth.slice(7);
	const user= await findUserBySession(getDb(), token);
	
	if (user === null) return c.json({ error: 'Not logged in' }, 401);	
	
	
	c.set('user', user);
	c.set('token', token);
	await next();

}

/**
 * Like requireUser, but never stops the request: for routes that logged-out visitors
 * may also use (GET /api/games/:id shows finished games to anyone).
 *   - a valid "Bearer <token>": c.set('user', user) and c.set('token', token)
 *   - anything else (no header, bad format, unknown token): c.set('user', null)
 * Then always await next().
 * @param {import('hono').Context} c
 * @param {() => Promise<void>} next
 */
export async function optionalUser(c, next) {
	const auth = c.req.header('Authorization') ?? '';
	
	let token = null;
	let user = null;
	
	if (auth.startsWith('Bearer ')) {
		token = auth.slice(7);
		user= await findUserBySession(getDb(), token);
	}
	
	c.set('user', user);
	if (user !== null) {
		c.set('token', token);
	}
	

	
	await next();
}
