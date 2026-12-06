import { test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import { checkPassword, hashPassword } from '../src/auth/password.js';

test('hashPassword returns a bcrypt hash, not the password', async () => {
	const hash = await hashPassword('correct horse');
	assert.equal(typeof hash, 'string');
	assert.notEqual(hash, 'correct horse');
	assert.match(hash, /^\$2[aby]\$/);
});

test('hashPassword uses at least 10 rounds', async () => {
	assert.ok(bcrypt.getRounds(await hashPassword('correct horse')) >= 10);
});

test('hashPassword gives a different hash each time (a new salt)', async () => {
	assert.notEqual(await hashPassword('correct horse'), await hashPassword('correct horse'));
});

test('checkPassword is true for the right password', async () => {
	const hash = await hashPassword('correct horse');
	assert.equal(await checkPassword('correct horse', hash), true);
});

test('checkPassword is false for a wrong password', async () => {
	const hash = await hashPassword('correct horse');
	assert.equal(await checkPassword('Correct horse', hash), false);
	assert.equal(await checkPassword('', hash), false);
});
