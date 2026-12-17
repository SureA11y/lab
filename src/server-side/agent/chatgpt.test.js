'use strict';

const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, generateKeyPairSync, sign } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createAgents } = require('./agents');
const { createChatGpt } = require('./chatgpt');
const { createLogin } = require('./chatgpt-login');

// Stands in for the sign-in and the service, on this computer.
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const base64 = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
let server;
let issuer;
let folder;
let file;
let seen;
let plan;

const idToken = (claims) => {
    const signed = `${base64({ alg: 'RS256', kid: 'k1' })}.${base64(claims)}`;
    return `${signed}.${sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url')}`;
};

before(async () => {
    server = http.createServer(async (req, res) => {
        let body = '';
        for await (const chunk of req) body += chunk;
        const url = new URL(req.url, issuer);
        const json = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
        if (url.pathname === '/.well-known/jwks.json') return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] });
        if (url.pathname.endsWith('/token')) {
            const form = Object.fromEntries(new URLSearchParams(body));
            seen.tokens.push(form);
            if (plan.refuses) return json({ error: { code: plan.refuses } }, 400);
            return json({
                access_token: `access-${seen.tokens.length}`, refresh_token: `refresh-${seen.tokens.length}`, expires_in: 3600, scope: 'openid chatgpt.tokens.use.direct',
                id_token: idToken({ iss: issuer, aud: 'app-1', nonce: plan.nonce, exp: Date.now() / 1000 + 60, sub: plan.subject ?? 'person-1', email: 'reader@example.com' }),
            });
        }
        if (url.pathname.endsWith('/revoke')) { seen.revoked = true; return json({}); }
        seen.authorization = req.headers.authorization;
        if (url.pathname === '/v1/models') return json({ models: [{ slug: 'model-a', display_name: 'Model A', visibility: 'list' }, { slug: 'hidden', visibility: 'hide' }] });
        const request = JSON.parse(body);
        seen.requests.push(request);
        if (plan.limit) return json({ error: { code: 'subscription_sharing_usage_limit_exceeded' } }, 429);
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const send = (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
        if (seen.requests.length === 1) send({ type: 'response.output_item.done', item: { type: 'function_call', call_id: 'c1', name: 'greet', arguments: '{"name":"Ada"}' } });
        else for (const delta of ['It said ', request.input.at(-1).output]) send({ type: 'response.output_text.delta', delta });
        send({ type: 'response.completed', response: { usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 60 }, output_tokens: 10 } } });
        return res.end();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    issuer = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });
beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'chatgpt-'));
    file = path.join(folder, 'chatgpt.json');
    seen = { tokens: [], requests: [] };
    plan = {};
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

/** Does in the sign-in page what a person would. */
async function approve(address, changes = {}) {
    const asked = new URL(address).searchParams;
    plan.nonce ??= asked.get('nonce');
    const back = new URL(asked.get('redirect_uri'));
    back.search = new URLSearchParams({ state: asked.get('state'), code: 'code-1', client_id: 'app-1', ...changes });
    return { asked, status: (await fetch(back)).status };
}
const signedIn = async () => {
    const login = createLogin({ file, issuer });
    await login.signIn(approve);
    return login;
};
const request = (extra = {}) => ({
    instructions: 'Rules', prompt: ['Report', 'Question'], timeoutMs: 5000,
    tools: [{ name: 'greet', description: 'Greets', input: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }, run: ({ name }) => `Hello ${name}` }],
    ...extra,
});

test('signing in keeps the account in a file only the person can read', async () => {
    const login = createLogin({ file, issuer });
    let asked;
    await login.signIn(async (address) => { ({ asked } = await approve(address)); });
    assert.equal(asked.get('code_challenge'), createHash('sha256').update(seen.tokens[0].code_verifier).digest('base64url'));
    assert.deepEqual(login.account(), { signedIn: true, email: 'reader@example.com' });
    assert.equal(await login.accessToken(), 'access-1');
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('a sign-in refused, forged, or of another account is not kept', async () => {
    const refused = createLogin({ file, issuer });
    await assert.rejects(refused.signIn((address) => approve(address, { error: 'access_denied' })), /permission/);
    plan = { nonce: 'another' };
    await assert.rejects(refused.signIn(approve), /could not be verified/);
    assert.equal(refused.account().signedIn, false);
    plan = {};
    const login = await signedIn();
    plan = { subject: 'person-2' };
    await assert.rejects(login.signIn(approve), /another account/);
});

test('an answer with another state is not taken', async () => {
    const stop = new AbortController();
    const signing = createLogin({ file, issuer }).signIn(async (address) => {
        assert.equal((await approve(address, { state: 'x' })).status, 404);
        stop.abort();
    }, stop.signal);
    await assert.rejects(signing, /not finished/);
});

test('the access is renewed once for everyone, and a sign-in that ended is said', async () => {
    const login = await signedIn();
    const age = () => fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), expiresAt: 0 }));
    age();
    assert.deepEqual(await Promise.all([login.accessToken(), login.accessToken()]), ['access-2', 'access-2']);
    assert.equal(seen.tokens.length, 2);
    age();
    plan.refuses = 'invalid_grant';
    await assert.rejects(login.accessToken(), /has ended/);
    assert.equal(login.account().signedIn, false);
});

test('signing out ends the session there and forgets it here', async () => {
    const login = await signedIn();
    assert.equal(await login.signOut(), true);
    assert.equal(seen.revoked, true);
    assert.equal(login.account().signedIn, false);
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /refresh|access/);
});

test('it answers with the tools given, and adds up what it took', async () => {
    const agent = createChatGpt({ login: await signedIn(), api: `${issuer}/v1` });
    const texts = [];
    const reply = await agent.ask(request({ effort: 'low', onText: (text) => texts.push(text) }));
    assert.deepEqual(reply, { ok: true, text: 'It said Hello Ada', usage: { read: 200, reused: 120, written: 20, steps: 2 } });
    assert.deepEqual(texts, ['It said ', 'It said Hello Ada']);
    assert.equal(seen.authorization, 'Bearer access-1');
    const [first] = seen.requests;
    assert.deepEqual([first.model, first.store, first.reasoning], ['model-a', false, { effort: 'low' }]);
    assert.deepEqual(first.input[0].content.map((c) => c.text), ['Report', 'Question']);
    assert.deepEqual(await agent.models(), [{ id: 'model-a', name: 'Model A' }]);
});

test('its problems are said in words', async () => {
    const agent = createChatGpt({ login: await signedIn(), api: `${issuer}/v1` });
    plan.limit = true;
    assert.match((await agent.ask(request())).problem, /reached the limit/);
    const stop = new AbortController();
    stop.abort();
    assert.equal((await agent.ask(request({ signal: stop.signal }))).problem, 'Stopped');
    const out = createChatGpt({ login: createLogin({ file: path.join(folder, 'none.json'), issuer }) });
    assert.match((await out.ask(request())).problem, /Nobody is signed in/);
});

test('the lab follows a sign-in until it ends, and a cancelled one is forgotten', async () => {
    const agents = createAgents({ agents: { chatgpt: createChatGpt({ login: createLogin({ file, issuer }) }) }, file: path.join(folder, 'chat.json') });
    await agents.signIn('chatgpt');
    assert.equal(agents.signInState('chatgpt').state, 'waiting');
    assert.equal(agents.cancelSignIn('chatgpt').state, 'none');
    const { url } = await agents.signIn('chatgpt');
    await approve(url);
    while (agents.signInState('chatgpt').state === 'waiting') await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(agents.signInState('chatgpt').state, 'done');
    assert.equal((await agents.status('chatgpt')).account, 'reader@example.com');
});
