import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { publicUser } from '../src/users.js';

const id = new ObjectId();
const stored = {
	_id: id,
	username: 'amy_1',
	email: 'amy@example.com',
	passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
	createdAt: new Date('2026-12-01')
};

test('publicUser keeps only id, username and email', () => {
	assert.deepEqual(publicUser(stored), {
		id: id.toString(),
		username: 'amy_1',
		email: 'amy@example.com'
	});
});

test('publicUser never includes the password hash', () => {
	const text = JSON.stringify(publicUser(stored));
	assert.ok(!text.includes('passwordHash'));
	assert.ok(!text.includes('$2b$'));
});

test('publicUser turns the ObjectId into a plain string', () => {
	assert.equal(typeof publicUser(stored).id, 'string');
});

test('publicUser does not change the user it is given', () => {
	const copy = { ...stored };
	publicUser(stored);
	assert.deepEqual(stored, copy);
});
