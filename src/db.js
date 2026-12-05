import { MongoClient } from 'mongodb';

// The connected database. Set once by connectDb, read by getDb.
let db = null;

/**
 * Connects to MongoDB and remembers the database so routes can use it.
 * Called once, from server.js, before the API starts listening.
 * @param {string} uri     the connection string (MONGODB_URI)
 * @param {string} dbName  the database to use inside the cluster (DB_NAME)
 * @returns {Promise<import('mongodb').Db>}
 */
export async function connectDb(uri, dbName) {
	const cli = new MongoClient(uri);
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
