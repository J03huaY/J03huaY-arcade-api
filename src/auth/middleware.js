// Middleware runs before a route's handler, e.g.
//   auth.get('/me', requireUser, (c) => { const user = c.get('user'); ... });

import { findUserBySession } from './sessions.js';
import { getDb } from '../db.js'


/**
 * Reads the "Authorization: Bearer <token>" header and finds the user for that token.
 *   - no header, a header that does not start with "Bearer ", or a token with no
 *     live session: answers 401 { error: 'Not logged in' } and the route never runs.
 *   - otherwise: sets c.get('user') to the user document and c.get('token') to the token.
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
 *   - a valid "Bearer <token>": c.get('user') is the user, c.get('token') the token
 *   - anything else (no header, bad format, unknown token): c.get('user') is null
 * The route always runs.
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
