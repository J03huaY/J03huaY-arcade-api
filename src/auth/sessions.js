import { randomBytes } from 'node:crypto';

// A session document in the "sessions" collection looks like this:
//   {
//     _id: 'a3f9...',          // the session token itself: 64 random hex characters
//     userId: ObjectId,        // whose session it is
//     createdAt: Date,
//     expiresAt: Date          // createdAt + SESSION_DAYS
//   }
// The token is what the SvelteKit server keeps in an httpOnly cookie and sends to the
// API as "Authorization: Bearer <token>". Deleting the document logs that session out.

export const SESSION_DAYS = 7;

/**
 * Starts a new session for a user and returns its token.
 * Make the token with randomBytes(32).toString('hex'), so nobody can guess it.
 * @param {import('mongodb').Db} db
 * @param {import('mongodb').ObjectId} userId
 * @returns {Promise<string>}  the token
 */
export async function createSession(db, userId) {
	const sessions = db.collection('sessions');

	const token = randomBytes(32).toString('hex');
	const now = new Date();
	const expiresAtMs = now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000;

	await sessions.insertOne({ _id: token, userId, createdAt: now, expiresAt : new Date(expiresAtMs)})
	return token;
}

/**
 * Finds the user a token belongs to.
 * Returns null if there is no such session, or if it has expired.
 * (MongoDB's TTL index deletes expired sessions, but only about once a minute,
 * so check expiresAt here too.)
 * @param {import('mongodb').Db} db
 * @param {string} token
 * @returns {Promise<object | null>}  the full user document, or null
 */
export async function findUserBySession(db, token) {
	const sessions = db.collection('sessions');
	const session = await sessions.findOne({ _id: token });
	if ( session === null) return null;
	const now = new Date();
	if (session.expiresAt < now.getTime()) 
		return null;
	return await db.collection('users').findOne({ _id: session.userId});

}

/**
 * Ends a session. Other sessions of the same user (other browsers) stay logged in.
 * @param {import('mongodb').Db} db
 * @param {string} token
 * @returns {Promise<void>}
 */
export async function deleteSession(db, token) {
	await db.collection('sessions').deleteOne({ _id: token});
}
