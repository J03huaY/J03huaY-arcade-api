// These tests talk to a real MongoDB: the cluster in MONGODB_URI, but a separate
// database called "arcade_test" that is emptied before and deleted after the run,
// so your real "arcade" data is never touched.
// Without MONGODB_URI (no .env), they are skipped.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { closeDb, connectDb, ensureIndexes, getDb } from '../src/db.js';

const uri = process.env.MONGODB_URI;
const TEST_DB = 'arcade_test';

let counter = 0;
/** A signup body with an email no other test has used. */
function newAccount() {
	counter++;
	return { username: `player_${counter}`, email: `player${counter}@example.com`, password: 'longenough' };
}

function request(method, path, { body, token } = {}) {
	const headers = {};
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	if (token) headers.Authorization = `Bearer ${token}`;
	return app.request(path, {
		method,
		headers,
		body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
	});
}

/** Signs up a fresh account and returns { account, user, token }. */
async function signUp() {
	const account = newAccount();
	const res = await request('POST', '/api/auth/signup', { body: account });
	assert.equal(res.status, 201, 'signup failed');
	const { user, token } = await res.json();
	return { account, user, token };
}

describe('auth routes', { skip: !uri && 'MONGODB_URI is not set' }, () => {
	before(async () => {
		const db = await connectDb(uri, TEST_DB);
		await db.dropDatabase();
		await ensureIndexes(db);
	});

	after(async () => {
		await getDb().dropDatabase();
		await closeDb();
	});

	describe('indexes', () => {
		test('users.email has a unique index', async () => {
			const indexes = await getDb().collection('users').indexes();
			const email = indexes.find((index) => Object.keys(index.key).join() === 'email');
			assert.ok(email, 'no index on users.email');
			assert.equal(email.unique, true);
		});

		test('sessions.expiresAt has a TTL index', async () => {
			const indexes = await getDb().collection('sessions').indexes();
			const expires = indexes.find((index) => Object.keys(index.key).join() === 'expiresAt');
			assert.ok(expires, 'no index on sessions.expiresAt');
			assert.equal(expires.expireAfterSeconds, 0);
		});
	});

	describe('POST /api/auth/signup', () => {
		test('201 with the public user and a session token', async () => {
			const account = newAccount();
			const res = await request('POST', '/api/auth/signup', { body: account });
			assert.equal(res.status, 201);
			const body = await res.json();
			assert.deepEqual(Object.keys(body.user).sort(), ['email', 'id', 'username']);
			assert.equal(body.user.username, account.username);
			assert.equal(body.user.email, account.email);
			assert.equal(typeof body.token, 'string');
			assert.ok(body.token.length >= 32, 'the token is too short to be hard to guess');
		});

		test('the response never contains the password or its hash', async () => {
			const account = newAccount();
			const res = await request('POST', '/api/auth/signup', { body: account });
			const text = await res.text();
			assert.ok(!text.includes(account.password));
			assert.ok(!text.includes('passwordHash'));
			assert.ok(!text.includes('$2'));
		});

		test('stores a bcrypt hash, not the password', async () => {
			const { account } = await signUp();
			const stored = await getDb().collection('users').findOne({ email: account.email });
			assert.ok(stored, 'the user was not saved');
			assert.notEqual(stored.passwordHash, account.password);
			assert.match(stored.passwordHash, /^\$2[aby]\$/);
			assert.equal(stored.password, undefined, 'the plain password was saved');
		});

		test('stores the email in lowercase', async () => {
			const account = newAccount();
			const res = await request('POST', '/api/auth/signup', {
				body: { ...account, email: account.email.toUpperCase() }
			});
			assert.equal(res.status, 201);
			assert.equal((await res.json()).user.email, account.email);
		});

		test('the token is a live session: GET /me works with it', async () => {
			const { user, token } = await signUp();
			const res = await request('GET', '/api/auth/me', { token });
			assert.equal(res.status, 200);
			assert.equal((await res.json()).user.id, user.id);
		});

		test('400 with field errors for invalid input', async () => {
			const res = await request('POST', '/api/auth/signup', {
				body: { username: 'x', email: 'nope', password: 'short' }
			});
			assert.equal(res.status, 400);
			const body = await res.json();
			assert.equal(typeof body.error, 'string');
			assert.deepEqual(Object.keys(body.fields).sort(), ['email', 'password', 'username']);
		});

		test('400 when the body is not JSON', async () => {
			const res = await request('POST', '/api/auth/signup', { body: 'this is not json' });
			assert.equal(res.status, 400);
			assert.equal(typeof (await res.json()).error, 'string');
		});

		test('409 when the email is already registered, whatever its case', async () => {
			const { account } = await signUp();
			const again = { ...newAccount(), email: account.email.toUpperCase() };
			const res = await request('POST', '/api/auth/signup', { body: again });
			assert.equal(res.status, 409);
			assert.equal(typeof (await res.json()).error, 'string');
		});
	});

	describe('POST /api/auth/login', () => {
		test('200 with the public user and a new token', async () => {
			const { account, user } = await signUp();
			const res = await request('POST', '/api/auth/login', {
				body: { email: account.email, password: account.password }
			});
			assert.equal(res.status, 200);
			const body = await res.json();
			assert.deepEqual(body.user, user);
			assert.equal(typeof body.token, 'string');
		});

		test('each login starts its own session', async () => {
			const { account, token: signupToken } = await signUp();
			const credentials = { email: account.email, password: account.password };
			const first = await (await request('POST', '/api/auth/login', { body: credentials })).json();
			const second = await (await request('POST', '/api/auth/login', { body: credentials })).json();
			assert.notEqual(first.token, second.token);
			assert.notEqual(first.token, signupToken);
		});

		test('the email is matched without caring about case or spaces', async () => {
			const { account } = await signUp();
			const res = await request('POST', '/api/auth/login', {
				body: { email: `  ${account.email.toUpperCase()} `, password: account.password }
			});
			assert.equal(res.status, 200);
		});

		test('401 for a wrong password', async () => {
			const { account } = await signUp();
			const res = await request('POST', '/api/auth/login', {
				body: { email: account.email, password: 'not the password' }
			});
			assert.equal(res.status, 401);
		});

		test('401 for an email with no account, with the same message as a wrong password', async () => {
			const { account } = await signUp();
			const wrongPassword = await request('POST', '/api/auth/login', {
				body: { email: account.email, password: 'not the password' }
			});
			const noAccount = await request('POST', '/api/auth/login', {
				body: { email: 'nobody@example.com', password: 'whatever1' }
			});
			assert.equal(noAccount.status, 401);
			assert.equal((await noAccount.json()).error, (await wrongPassword.json()).error);
		});

		test('400 for missing fields', async () => {
			const res = await request('POST', '/api/auth/login', { body: { email: 'amy@example.com' } });
			assert.equal(res.status, 400);
			assert.deepEqual(Object.keys((await res.json()).fields), ['password']);
		});

		test('400 when the body is not JSON', async () => {
			const res = await request('POST', '/api/auth/login', { body: '{"email": ' });
			assert.equal(res.status, 400);
		});

		test('the response never contains the password hash', async () => {
			const { account } = await signUp();
			const res = await request('POST', '/api/auth/login', {
				body: { email: account.email, password: account.password }
			});
			const text = await res.text();
			assert.ok(!text.includes('passwordHash'));
			assert.ok(!text.includes('$2'));
		});
	});

	describe('GET /api/auth/me', () => {
		test('200 with the public user for a valid token', async () => {
			const { user, token } = await signUp();
			const res = await request('GET', '/api/auth/me', { token });
			assert.equal(res.status, 200);
			assert.deepEqual(await res.json(), { user });
		});

		test('401 without an Authorization header', async () => {
			const res = await request('GET', '/api/auth/me');
			assert.equal(res.status, 401);
			assert.equal(typeof (await res.json()).error, 'string');
		});

		test('401 for a token that is not a session', async () => {
			const res = await request('GET', '/api/auth/me', { token: 'made-up-token' });
			assert.equal(res.status, 401);
		});

		test('401 for a header that is not "Bearer <token>"', async () => {
			const { token } = await signUp();
			const res = await app.request('/api/auth/me', { headers: { Authorization: token } });
			assert.equal(res.status, 401);
		});

		test('401 for an expired session, even before MongoDB deletes it', async () => {
			const { user } = await signUp();
			const stored = await getDb().collection('users').findOne({ email: user.email });
			await getDb().collection('sessions').insertOne({
				_id: 'expired-session-token',
				userId: stored._id,
				createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
				expiresAt: new Date(Date.now() - 60 * 60 * 1000)
			});
			const res = await request('GET', '/api/auth/me', { token: 'expired-session-token' });
			assert.equal(res.status, 401);
		});
	});

	describe('POST /api/auth/logout', () => {
		test('200, and the token stops working', async () => {
			const { token } = await signUp();
			const res = await request('POST', '/api/auth/logout', { token });
			assert.equal(res.status, 200);
			const me = await request('GET', '/api/auth/me', { token });
			assert.equal(me.status, 401);
		});

		test('deletes the session from the database', async () => {
			const { token } = await signUp();
			await request('POST', '/api/auth/logout', { token });
			assert.equal(await getDb().collection('sessions').findOne({ _id: token }), null);
		});

		test('only ends that session: the same user stays logged in elsewhere', async () => {
			const { account, token: phone } = await signUp();
			const login = await request('POST', '/api/auth/login', {
				body: { email: account.email, password: account.password }
			});
			const { token: laptop } = await login.json();
			await request('POST', '/api/auth/logout', { token: phone });
			const me = await request('GET', '/api/auth/me', { token: laptop });
			assert.equal(me.status, 200);
		});

		test('401 without a token', async () => {
			const res = await request('POST', '/api/auth/logout');
			assert.equal(res.status, 401);
		});
	});
});
