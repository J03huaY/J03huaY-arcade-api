import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidGameId, validateShot } from '../src/games/validate.js';

function failedFields(result) {
	assert.equal(result.ok, false, 'expected the input to be rejected');
	return Object.keys(result.errors).sort();
}

// validateShot

test('validateShot: accepts whole numbers from 0 to 9', () => {
	assert.deepEqual(validateShot({ x: 0, y: 9 }), { ok: true, value: { x: 0, y: 9 } });
	assert.deepEqual(validateShot({ x: 9, y: 0 }), { ok: true, value: { x: 9, y: 0 } });
});

test('validateShot: drops fields it does not know about', () => {
	assert.deepEqual(validateShot({ x: 3, y: 4, hit: true }), { ok: true, value: { x: 3, y: 4 } });
});

test('validateShot: rejects squares off the board', () => {
	assert.deepEqual(failedFields(validateShot({ x: -1, y: 0 })), ['x']);
	assert.deepEqual(failedFields(validateShot({ x: 10, y: 0 })), ['x']);
	assert.deepEqual(failedFields(validateShot({ x: 0, y: -1 })), ['y']);
	assert.deepEqual(failedFields(validateShot({ x: 0, y: 10 })), ['y']);
});

test('validateShot: rejects anything that is not a whole number', () => {
	assert.deepEqual(failedFields(validateShot({ x: 1.5, y: 2 })), ['x']);
	assert.deepEqual(failedFields(validateShot({ x: '3', y: 2 })), ['x']);
	assert.deepEqual(failedFields(validateShot({ x: 3, y: null })), ['y']);
	assert.deepEqual(failedFields(validateShot({ x: NaN, y: Infinity })), ['x', 'y']);
});

test('validateShot: rejects missing fields and bodies that are not objects', () => {
	assert.deepEqual(failedFields(validateShot({})), ['x', 'y']);
	for (const body of [undefined, null, 'x=1', [1, 2], 42]) {
		assert.deepEqual(failedFields(validateShot(body)), ['x', 'y']);
	}
});

test('validateShot: every error message is a non-empty string', () => {
	for (const message of Object.values(validateShot({}).errors)) {
		assert.equal(typeof message, 'string');
		assert.ok(message.length > 0);
	}
});

// isValidGameId

test('isValidGameId: accepts 24 hexadecimal characters', () => {
	assert.equal(isValidGameId('6752a1b2c3d4e5f6a7b8c9d0'), true);
	assert.equal(isValidGameId('6752A1B2C3D4E5F6A7B8C9D0'), true);
});

test('isValidGameId: rejects anything else', () => {
	for (const id of [
		'',
		'not-an-id',
		'abcdefghijkl', // 12 characters: ObjectId.isValid would accept this
		'6752a1b2c3d4e5f6a7b8c9d', // 23
		'6752a1b2c3d4e5f6a7b8c9d0a', // 25
		'6752a1b2c3d4e5f6a7b8c9zz',
		undefined,
		null,
		123
	]) {
		assert.equal(isValidGameId(id), false, String(id));
	}
});
