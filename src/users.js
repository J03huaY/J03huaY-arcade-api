// A user document in the "users" collection looks like this:
//   {
//     _id: ObjectId,
//     username: 'josh_1',
//     email: 'josh@example.com',     // always lowercase, unique (see ensureIndexes)
//     passwordHash: '$2b$10$...',    // never leaves the server
//     createdAt: Date
//   }

/**
 * The only version of a user that the API ever sends back.
 * Picks out what the client needs and turns the ObjectId into a plain string.
 * Never includes passwordHash.
 * @param {{ _id: import('mongodb').ObjectId, username: string, email: string }} user
 * @returns {{ id: string, username: string, email: string }}
 */
export function publicUser(user) {
	return {id: user._id.toString(), username: user.username, email: user.email};
}
