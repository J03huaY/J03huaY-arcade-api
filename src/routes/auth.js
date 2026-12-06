import { Hono } from 'hono';
import { publicUser} from '../users.js';
import { requireUser } from '../auth/middleware.js';
import { deleteSession, createSession } from '../auth/sessions.js';
import { getDb } from '../db.js';
import { validateLogin, validateSignup } from '../auth/validate.js';
import { checkPassword, hashPassword } from '../auth/password.js';

// Every route here is mounted under /api/auth in app.js:
//   app.route('/api/auth', auth);
// so auth.post('/signup', ...) answers POST /api/auth/signup.
//
// Error responses always look like { error: 'short message' }.
// A validation error adds the field messages: { error: 'Invalid input', fields: { email: '...' } }.
// Every user in a response goes through publicUser(), so passwordHash never leaves the server.

export const auth = new Hono();

auth.get('/me', requireUser, (c) => {
    const user = c.get('user');
    return c.json({ user: publicUser(user)}, 200);
});

auth.post('/signup', async(c) => {
    let body;
    try {
	    body = await c.req.json();
    } catch {
	    return c.json({ error: 'Request body must be JSON' }, 400);
    }

    const result = validateSignup(body);
    if (!result.ok) {
        return c.json({ error: 'Invalid input', fields: result.errors }, 400);
    }

    const password = await hashPassword(result.value.password);
    if (await getDb().collection('users').findOne({ email: result.value.email}))
        return c.json({ error: 'This email has been used', fields: result.errors }, 409);
    const user = {username: result.value.username, email:result.value.email, passwordHash: password,
         createdAt: new Date()};
    const { insertedId } = await getDb().collection('users').insertOne(user);
    user._id = insertedId;   
    const token = await createSession(getDb(), user._id);
    return c.json({ user: publicUser(user), token }, 201);
    

    

})

auth.post('/login', async(c) => {
    let body;
    try {
	    body = await c.req.json();
    } catch {
	    return c.json({ error: 'Request body must be JSON' }, 400);
    }
    
    const result = validateLogin(body);
    if (!result.ok) {
        return c.json({ error: 'Invalid input', fields: result.errors }, 400);
    }

    const user = await getDb().collection('users').findOne({ email: result.value.email});
    if (user === null) return c.json({ error: 'Wrong info'}, 401);
    
    const password = result.value.password;
    const match = await checkPassword(password, user.passwordHash);
    if (!match) return c.json({ error: 'Wrong info'}, 401);

    const token = await createSession(getDb(), user._id);
    return c.json({ user: publicUser(user), token}, 200);


})

auth.post('/logout', requireUser, async (c) => {
    const token = c.get('token');
    await deleteSession(getDb(), token);
    return c.json({ok: true}, 200);

})
// TODO: POST /signup   body: { username, email, password }
//   - read the JSON body. If it is not valid JSON, c.req.json() throws:
//     catch that and answer 400 (otherwise onError turns it into a 500).
//   - validateSignup. Invalid: 400 { error: 'Invalid input', fields: result.errors }
//   - email already used: 409 { error: 'That email is already registered' }
//     (MongoDB throws an error with code 11000 when the unique index is broken)
//   - hash the password, insert the user, start a session
//   - 201 { user: publicUser(user), token }

// TODO: POST /login    body: { email, password }
//   - bad JSON: 400. validateLogin fails: 400 { error: 'Invalid input', fields }
//   - no user with that email, or the password does not match:
//     401 { error: 'Wrong email or password' }   (the same message for both, so
//     nobody can use the login form to find out which emails have accounts)
//   - start a new session: 200 { user: publicUser(user), token }

// TODO: POST /logout   needs requireUser
//   - delete this request's session: 200 { ok: true }

// TODO: GET /me        needs requireUser
//   - 200 { user: publicUser(user) }
