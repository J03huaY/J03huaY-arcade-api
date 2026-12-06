
/**
 * Rules for signing up:
 *   username  a string; after trimming spaces, 3 to 20 characters,
 *             only letters, numbers and underscores
 *   email     a string; trimmed and lowercased, then it must look like name@domain.tld
 *   password  a string of 8 to 72 characters (bcrypt ignores anything past 72).
 *             Do NOT trim it: spaces in a password are allowed.
 * body may be anything at all (undefined, a number, an array...), because it comes
 * straight from the request.
 * @param {unknown} body
 * @returns {{ ok: true, value: { username: string, email: string, password: string } }
 *         | { ok: false, errors: Record<string, string> }}
 */
export function validateSignup(body) {
	if (typeof(body) !== 'object' || body === null || Array.isArray(body)) body = {};
	
	const errors = {};
	let username;
	if (typeof body.username !== 'string') {
		errors.username = 'Username is not defined';
	} else {
		username = body.username.trim();
		if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
			errors.username = 'Username must be 3-20 letters, numbers or underscores';
		}
	}

	let email;
	if (typeof body.email !== 'string') {
		errors.email = "Email is not defined";
	} else {
		email = body.email.trim().toLowerCase();
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
			errors.email = 'Emails must be valid';
		}
	}

	let password;
	if (typeof body.password !== 'string') {
		errors.password = "Password is not defined";
	} else {
		password = body.password;
		if (password.length < 8 || password.length > 72) {
			errors.password = 'Your password must be a string of 8 to 72 chars';
		}
	}
	if (Object.keys(errors).length > 0) return {ok: false, errors};
	return { ok: true, value: { username, email, password } };
}

/**
 * Rules for logging in: email and password must both be non-empty strings.
 * The email is trimmed and lowercased so it matches how signup stored it.
 * No length rules here: a wrong password should get "wrong email or password"
 * from the route, not a validation error.
 * @param {unknown} body
 * @returns {{ ok: true, value: { email: string, password: string } }
 *         | { ok: false, errors: Record<string, string> }}
 */
export function validateLogin(body) {
	if (typeof(body) !== 'object' || body === null || Array.isArray(body)) body = {};
	
	const errors = {};

	let email;
	if (typeof body.email !== 'string') {
		errors.email = "Email must be valid";
	} else {
		email = body.email.trim().toLowerCase();
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
			errors.email = 'Emails must be valid';
		}
	}

	let password;
	if (typeof body.password !== 'string' || body.password == '') {
		errors.password = "Password is not valid";
	} else {
		password = body.password;
	}
	if (Object.keys(errors).length > 0) return {ok: false, errors};
	return { ok: true, value: { email, password } };

}
