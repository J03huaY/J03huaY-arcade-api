import { MongoClient } from 'mongodb';

// The connected database. Set once by connectDb, read by getDb.
let db = null;
let client = null;

/**
 * Connects to MongoDB and remembers the database so routes can use it.
 * Called once, from server.js, before the API starts listening.
 * @param {string} uri     the connection string (MONGODB_URI)
 * @param {string} dbName  the database to use inside the cluster (DB_NAME)
 * @returns {Promise<import('mongodb').Db>}
 */
export async function connectDb(uri, dbName) {
	const cli = new MongoClient(uri);
	client = cli;
	await cli.connect();
	db = cli.db(dbName);
	return db;
}

/**
 * Returns the database connectDb connected to.
 * @returns {import('mongodb').Db}
 */
export function getDb() {
	if (db === null)
		throw new Error('Not connected to db, check connectDb');

	return db;
}

/**
 * Creates the indexes the API relies on. Safe to run every time the server starts:
 * MongoDB skips an index that already exists.
 *   - users.email is unique, so two accounts can never share an email (even if two
 *     signups arrive at the same moment).
 *   - sessions.expiresAt is a TTL index, so MongoDB deletes a session once it expires.
 * @param {import('mongodb').Db} db
 * @returns {Promise<void>}
 */
export async function ensureIndexes(db) {
	await db.collection('users').createIndex({ email: 1 }, { unique: true });
	// GitHub ids are unique; sparse, because password accounts have no githubId at all
	await db.collection('users').createIndex({ githubId: 1 }, { unique: true, sparse: true });
	await db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
}

/**
 * Closes the connection connectDb opened, and forgets the database.
 * The tests call it at the end, otherwise Node keeps waiting on the open connection.
 * @returns {Promise<void>}
 */
export async function closeDb() {
	if (client !== null) await client.close();
	db = null;
	client = null;
}
