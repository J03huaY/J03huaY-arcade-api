// Checks for the parts of a game request that come from the client.

/**
 * Checks the body of POST /api/games/:id/shots.
 * x and y must both be whole numbers from 0 to 9 (x is the column, y is the row).
 * Strings such as '3' are rejected: the client must send numbers.
 * Same shapes as the auth validators:
 *   { ok: true, value: { x, y } }  or  { ok: false, errors: { x?: '...', y?: '...' } }
 * Whether that square was already fired at is NOT checked here: that depends on the
 * game, so the route checks it with isValidShot and answers 409.
 * @param {unknown} body
 */
export function validateShot(body) {
	let errors = {};
	if (typeof body !== 'object' || body === null || body === undefined || Array.isArray(body)) {
		return {ok : false, errors: {x:'error', y: 'error'}};
	} 
	const x = body.x;
	const y = body.y;
	if (!Number.isInteger(x) || x < 0 || x > 9) errors.x = 'invalid x';

	if (!Number.isInteger(y) || y < 0 || y > 9) errors.y = 'invalid y';

	if (Object.keys(errors).length > 0) return {ok: false, errors};
	return { ok: true, value: { x, y } };
}

/**
 * True if id looks like a MongoDB ObjectId: exactly 24 hexadecimal characters (0-9, a-f).
 * The route answers 400 for anything else, before asking the database.
 * (ObjectId.isValid is not enough: it also accepts any 12-character string.)
 * @param {string} id
 * @returns {boolean}
 */
export function isValidGameId(id) {
	return typeof id === 'string' && /^[0-9a-f]{24}$/i.test(id);
}
