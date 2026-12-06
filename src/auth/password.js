import bcrypt from 'bcrypt';

// How much work bcrypt does per hash. Each +1 doubles the time.
// 10 to 12 is the usual range: slow for an attacker, still fast enough for a login.
const SALT_ROUNDS = 10;

/**
 * Turns a plain password into a bcrypt hash to store in the database.
 * Never store the password itself.
 * @param {string} password
 * @returns {Promise<string>}
 */
export async function hashPassword(password) {
	return await bcrypt.hash(password, SALT_ROUNDS);
}

/**
 * Checks a plain password against a stored hash.
 * @param {string} password
 * @param {string} hash
 * @returns {Promise<boolean>}
 */
export async function checkPassword(password, hash) {
	return await bcrypt.compare(password, hash);
}
