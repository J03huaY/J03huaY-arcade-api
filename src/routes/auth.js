import { Hono } from 'hono';
import { publicUser} from '../users.js';
import { requireUser } from '../auth/middleware.js';
import { deleteSession, createSession } from '../auth/sessions.js';
import { getDb } from '../db.js';
import { validateLogin, validateSignup } from '../auth/validate.js';
import { checkPassword, hashPassword } from '../auth/password.js';
import { signTicket } from '../auth/tickets.js';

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
    if (!user.passwordHash) return c.json({ error: 'This account logs in with GitHub' }, 401);
    const password = result.value.password;
    const match = await checkPassword(password, user.passwordHash);
    if (!match) return c.json({ error: 'Wrong info'}, 401);

    const token = await createSession(getDb(), user._id);
    return c.json({ user: publicUser(user), token}, 200);


})

/**
 * POST /api/auth/github  { code }
 * Logs in with GitHub. The SvelteKit server has already checked the state and passes on
 * the one-time code GitHub gave it. This server trades the code for a token itself,
 * so the client secret never leaves the API.
 *   200 { user, token }  same answer as /login
 *   400 no code, or the GitHub account has no verified email
 *   401 GitHub did not accept the code
 *   409 a password account already uses this email (log in with the password instead)
 */
auth.post('/github', async (c) => {
    let body;
    try {
        body = await c.req.json();
    } catch {
        return c.json({ error: 'Request body must be JSON' }, 400);
    }
    if (typeof body.code !== 'string' || body.code === '') return c.json({ error: 'Missing code' }, 400);

    // 1. trade the code for an access token
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: process.env.GITHUB_CLIENT_ID, client_secret: process.env.GITHUB_CLIENT_SECRET, code: body.code }),    
    });
    const { access_token } = await tokenRes.json();
    if (!access_token) return c.json({ error: 'GitHub did not accept the code' }, 401);

    const headers = { Authorization: `Bearer ${access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'arcade-api' };
    const ghUser = await (await fetch('https://api.github.com/user', { headers })).json();
    const emails = await (await fetch('https://api.github.com/user/emails', { headers })).json();
    const primary = emails.find((e) => e.primary && e.verified);   // the primary email, and GitHub has verified it
    if (!primary) return c.json({ error: 'Your GitHub account has no verified email' }, 400);
    const email = primary.email.toLowerCase();

    const users = getDb().collection('users');

    // someone who has logged in with GitHub before
    let user = await users.findOne({ githubId: ghUser.id });

    if (user === null) {
        // same-email rule: a password account already uses this email -> refuse
        if (await users.findOne({ email })) return c.json({ error: 'This email already has an account. Log in with your password.' }, 409);
        // a new account: a githubId instead of a passwordHash
        user = {
            username: ghUser.login.replaceAll('-', '_').slice(0, 20).padEnd(3, '_'),
            email,
            githubId: ghUser.id,
            createdAt: new Date()
        };
        const { insertedId } = await users.insertOne(user);
        user._id = insertedId;
    }

    // the same session and the same answer as a password login
    const token = await createSession(getDb(), user._id);
    return c.json({ user: publicUser(user), token }, 200);
});

auth.post('/logout', requireUser, async (c) => {
    const token = c.get('token');
    await deleteSession(getDb(), token);
    return c.json({ok: true}, 200);

})

auth.post('/ticket', requireUser, (c) => {
    const user = c.get('user');
    const ticket = signTicket(user);
    return c.json({ ticket}, 200);
})