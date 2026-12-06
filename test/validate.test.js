import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateLogin, validateSignup } from '../src/auth/validate.js';

const good = { username: 'amy_1', email: 'amy@example.com', password: 'longenough' };

/** The names of the fields that failed, in alphabetical order. */
function failedFields(result) {
	assert.equal(result.ok, false, 'expected the input to be rejected');
	return Object.keys(result.errors).sort();
}

// validateSignup

test('validateSignup: accepts a good signup', () => {
	assert.deepEqual(validateSignup(good), { ok: true, value: good });
});

test('validateSignup: trims the username and email, and lowercases the email', () => {
	const result = validateSignup({ ...good, username: '  amy_1 ', email: '  Amy@Example.COM ' });
	assert.equal(result.ok, true);
	assert.equal(result.value.username, 'amy_1');
	assert.equal(result.value.email, 'amy@example.com');
});

test('validateSignup: keeps spaces in the password', () => {
	const result = validateSignup({ ...good, password: '  spaced pass  ' });
	assert.equal(result.ok, true);
	assert.equal(result.value.password, '  spaced pass  ');
});

test('validateSignup: drops fields it does not know about', () => {
	const result = validateSignup({ ...good, isAdmin: true });
	assert.deepEqual(result, { ok: true, value: good });
});

test('validateSignup: rejects a body that is not an object', () => {
	for (const body of [undefined, null, 42, 'amy', []]) {
		assert.deepEqual(failedFields(validateSignup(body)), ['email', 'password', 'username']);
	}
});

test('validateSignup: rejects an empty object, field by field', () => {
	assert.deepEqual(failedFields(validateSignup({})), ['email', 'password', 'username']);
});

test('validateSignup: every error message is a non-empty string', () => {
	const { errors } = validateSignup({});
	for (const message of Object.values(errors)) {
		assert.equal(typeof message, 'string');
		assert.ok(message.length > 0);
	}
});

test('validateSignup: lists only the fields that are wrong', () => {
	assert.deepEqual(failedFields(validateSignup({ ...good, password: 'short' })), ['password']);
});

test('validateSignup: username must be 3 to 20 characters', () => {
	assert.deepEqual(failedFields(validateSignup({ ...good, username: 'ab' })), ['username']);
	assert.deepEqual(failedFields(validateSignup({ ...good, username: 'a'.repeat(21) })), ['username']);
	assert.equal(validateSignup({ ...good, username: 'abc' }).ok, true);
	assert.equal(validateSignup({ ...good, username: 'a'.repeat(20) }).ok, true);
});

test('validateSignup: username allows only letters, numbers and underscores', () => {
	for (const username of ['amy smith', 'amy!', 'amy-1', '<b>amy</b>']) {
		assert.deepEqual(failedFields(validateSignup({ ...good, username })), ['username'], username);
	}
});

test('validateSignup: a username of only spaces is too short', () => {
	assert.deepEqual(failedFields(validateSignup({ ...good, username: '     ' })), ['username']);
});

test('validateSignup: rejects emails that do not look like name@domain.tld', () => {
	for (const email of ['amy', 'amy@', '@example.com', 'amy@example', 'a b@example.com', '']) {
		assert.deepEqual(failedFields(validateSignup({ ...good, email })), ['email'], email);
	}
});

test('validateSignup: password must be 8 to 72 characters', () => {
	assert.deepEqual(failedFields(validateSignup({ ...good, password: '1234567' })), ['password']);
	assert.deepEqual(failedFields(validateSignup({ ...good, password: 'a'.repeat(73) })), ['password']);
	assert.equal(validateSignup({ ...good, password: '12345678' }).ok, true);
	assert.equal(validateSignup({ ...good, password: 'a'.repeat(72) }).ok, true);
});

test('validateSignup: fields that are not strings are rejected', () => {
	const result = validateSignup({ username: 123, email: ['amy@example.com'], password: 12345678 });
	assert.deepEqual(failedFields(result), ['email', 'password', 'username']);
});

// validateLogin

test('validateLogin: accepts an email and password, cleaning up the email', () => {
	assert.deepEqual(validateLogin({ email: ' Amy@Example.com ', password: 'longenough' }), {
		ok: true,
		value: { email: 'amy@example.com', password: 'longenough' }
	});
});

test('validateLogin: does not apply the signup length rules to the password', () => {
	assert.equal(validateLogin({ email: 'amy@example.com', password: 'x' }).ok, true);
});

test('validateLogin: rejects missing or empty fields', () => {
	assert.deepEqual(failedFields(validateLogin({})), ['email', 'password']);
	assert.deepEqual(failedFields(validateLogin({ email: '  ', password: '' })), ['email', 'password']);
	assert.deepEqual(failedFields(validateLogin({ email: 'amy@example.com' })), ['password']);
});

test('validateLogin: rejects a body that is not an object', () => {
	for (const body of [undefined, null, 'amy', []]) {
		assert.deepEqual(failedFields(validateLogin(body)), ['email', 'password']);
	}
});
