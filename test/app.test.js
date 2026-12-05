import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { getDb } from '../src/db.js';

// A route that always throws, so we can see what onError sends back.
// It has to be added before the first request reaches the app.
app.get('/api/test-only/boom', () => {
	throw new Error('secret database password leaked in this message');
});

// Hono can answer a request without a real server or port: app.request(path, options).

test('GET /api/health answers 200 with { ok: true }', async () => {
	const res = await app.request('/api/health');
	assert.equal(res.status, 200);
	assert.deepEqual(await res.json(), { ok: true });
});

test('an unknown route answers 404 with a JSON error', async () => {
	const res = await app.request('/api/no-such-route');
	assert.equal(res.status, 404);
	assert.deepEqual(await res.json(), { error: 'Not found' });
});

test('a thrown error answers 500 with a JSON error', async (t) => {
	t.mock.method(console, 'error', () => {}); // keep the test output clean
	const res = await app.request('/api/test-only/boom');
	assert.equal(res.status, 500);
	assert.deepEqual(await res.json(), { error: 'Something went wrong' });
});

test('onError does not send the error message to the client', async (t) => {
	t.mock.method(console, 'error', () => {});
	const res = await app.request('/api/test-only/boom');
	const text = await res.text();
	assert.ok(!text.includes('secret'), 'the response leaked err.message');
});

test('onError logs the error on the server', async (t) => {
	const logged = t.mock.method(console, 'error', () => {});
	await app.request('/api/test-only/boom');
	assert.ok(logged.mock.callCount() >= 1, 'console.error was not called');
});

test('getDb throws a clear error if connectDb has not run yet', () => {
	assert.throws(() => getDb(), /connectDb/);
});
