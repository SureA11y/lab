'use strict';

/**
 * The report chat's calls (docs/design/report-chat-design.md). They are for
 * the lab's own page, on this computer: whoever makes them uses the plan of
 * the account signed in here, and the server has no login.
 */

const { createHash, randomUUID } = require('crypto');
const { hostnameOf } = require('../request-guard');
const { createAgents } = require('./agents');
const { answer, carried } = require('./chat');
const { LAB_FOLDER, extraFolder, readLibraries } = require('./library');
const { checkDigest } = require('../../shared/digest-text');
const { checkScope, openSaved } = require('./saved-tools');
const { checkWorkflow } = require('./workflow-text');

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);
const MAX_REPORTS = 6;
const MAX_AT_ONCE = 3;
const MAX_MESSAGES = 200;
const PICTURE_WAIT_MS = 15_000;

/** Why the chat is off, or null when it is on. */
function offReason({ wanted, host }) {
    if (!wanted) return 'The chat is off. Start the lab without A11Y_AGENT=0 to use it.';
    if (!LOOPBACK.has(String(host || '').toLowerCase())) return `The chat is off: the lab listens on ${host}, and whoever reached it could use this computer's account. It works on 127.0.0.1 only.`;
    return null;
}

function checkMessages(messages) {
    const ok = Array.isArray(messages) && messages.length > 0 && messages.length <= MAX_MESSAGES
        && messages.every((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
        && messages.at(-1).role === 'user';
    return ok;
}

/** What the page sent for a message to be about; `{ kind: 'saved' }` is the Saved section, with nothing in view. */
function checkSubject(digest) {
    if (digest?.kind === 'saved') return { version: 1, kind: 'saved' };
    return digest?.kind === 'workflow' ? checkWorkflow(digest) : checkDigest(digest);
}

function registerChatRoutes(app, { wanted = false, host = '127.0.0.1', agents: given = null, library = readLibraries, savedLibrary = null } = {}) {
    const off = offReason({ wanted, host });
    if (off) {
        app.get('/api/chat/state', (_req, res) => res.set('Cache-Control', 'no-store').json({ enabled: false, reason: off }));
        return { off };
    }

    const agents = given ?? createAgents();
    // The last reports the page sent, by what they hold.
    const reports = new Map();
    let running = 0;
    // The pictures an answer is waiting for the page to send.
    const awaited = new Map();

    app.use('/api/chat', (req, res, next) => {
        const { origin, host: asked } = req.headers;
        const own = !origin || origin.toLowerCase() === `http://${String(asked).toLowerCase()}`;
        if (!own || !LOOPBACK.has(hostnameOf(asked))) return res.status(403).json({ error: 'The chat answers only the lab\'s own page, on this computer.' });
        res.set('Cache-Control', 'no-store');
        return next();
    });

    app.get('/api/chat/state', async (_req, res) => {
        const { id, name, ready, account, problem } = await agents.status(agents.current().id);
        res.json({ enabled: true, id, agent: name, ready, account, problem });
    });

    const call = (method, route, run) => app[method](`/api/chat/${route}`, async (req, res) => {
        try {
            res.json(await run(req.params.id, req.body, req.query));
        } catch (error) {
            res.status(error.status ?? 502).json({ error: error.message });
        }
    });
    // `report`, an id the page has, adds what that report takes.
    call('get', 'settings', (_id, _body, { report }) => {
        const files = library();
        return {
            ...agents.choice(), agents: agents.ids.map((id) => ({ id, name: agents.get(id).name })),
            folders: { lab: LAB_FOLDER, extra: extraFolder() }, carried: carried(reports.get(report), files),
        };
    });
    call('put', 'settings', (_id, body) => agents.choose(body));
    call('get', 'agents/:id', agents.status);
    call('get', 'agents/:id/models', agents.models);
    call('post', 'agents/:id/sign-in', agents.signIn);
    call('get', 'agents/:id/sign-in', agents.signInState);
    call('delete', 'agents/:id/sign-in', agents.cancelSignIn);
    call('post', 'agents/:id/sign-out', agents.signOut);

    app.post('/api/chat/report', (req, res) => {
        let digest;
        try { digest = checkSubject(req.body); } catch (error) { return res.status(400).json({ error: error.message }); }
        const id = createHash('sha256').update(JSON.stringify(digest)).digest('hex').slice(0, 24);
        reports.delete(id);
        reports.set(id, digest);
        if (reports.size > MAX_REPORTS) reports.delete(reports.keys().next().value);
        return res.json({ reportId: id });
    });

    /** Asks the page for a finding's picture, which has the report's images. */
    const pictureFrom = (send, signal) => (id) => new Promise((resolve, reject) => {
        const request = randomUUID();
        const end = () => { awaited.delete(request); clearTimeout(timer); signal.removeEventListener('abort', stopped); };
        const stopped = () => { end(); reject(new Error('Stopped')); };
        const timer = setTimeout(() => { end(); reject(new Error('its picture could not be read')); }, PICTURE_WAIT_MS);
        signal.addEventListener('abort', stopped);
        awaited.set(request, (image) => { end(); if (image) resolve(image); else reject(new Error('its picture could not be read')); });
        send({ type: 'picture', request, id });
    });

    // { request, image: 'data:image/png;base64,…' }, or no image when the page has none.
    app.post('/api/chat/picture', (req, res) => {
        const given = awaited.get(req.body?.request);
        if (!given) return res.status(404).json({ error: 'Nobody is waiting for this picture' });
        const [, mimeType, data] = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(req.body.image || '') || [];
        given(data ? { mimeType, data } : null);
        return res.json({ ok: true });
    });

    // Answers with a line of JSON per event: { type: "use", words },
    // { type: "text", text } (the whole text so far), { type: "picture",
    // request, id } (to answer at /api/chat/picture), then
    // { type: "done", text, skills, documents, saved, usage } (proposal or plan too, when it made one) or
    // { type: "failed", problem, text, usage }.
    app.post('/api/chat/message', async (req, res) => {
        const { reportId, messages, saved: asked } = req.body || {};
        if (!checkMessages(messages)) return res.status(400).json({ error: 'A message is needed' });
        const digest = reports.get(reportId);
        if (!digest) return res.status(409).json({ error: 'The report has to be sent again' });
        let scope;
        try { scope = savedLibrary && checkScope(asked); } catch (error) { return res.status(400).json({ error: error.message }); }
        if (digest.kind === 'saved' && !scope) return res.status(400).json({ error: 'Choose what to look in first' });
        if (running >= MAX_AT_ONCE) return res.status(429).json({ error: 'Other messages are still being answered. Try again when they end.' });

        const stop = new AbortController();
        res.on('close', () => stop.abort());
        res.set('Content-Type', 'application/x-ndjson; charset=utf-8');
        const send = (event) => { if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`); };
        running += 1;
        const started = Date.now();
        try {
            const { agent, model, effort } = agents.current();
            const saved = scope ? await openSaved(savedLibrary, scope) : null;
            const savedOff = !scope && !!savedLibrary && (await savedLibrary.list()).entries.length > 0;
            const reply = await answer({
                agent, digest, messages, saved, savedOff, model, effort, library: library(), signal: stop.signal,
                onText: (text) => send({ type: 'text', text }),
                onUse: (words) => send({ type: 'use', words }),
                getPicture: pictureFrom(send, stop.signal),
            });
            const { ok, text, problem, skills, documents, saved: read, proposal, plan } = reply;
            const usage = reply.usage?.steps ? { ...reply.usage, seconds: Math.round((Date.now() - started) / 100) / 10 } : undefined;
            send(ok ? { type: 'done', text, skills, documents, saved: read, usage, proposal, plan } : { type: 'failed', problem, text, usage });
        } catch (error) {
            send({ type: 'failed', problem: error.message, text: '' });
        } finally {
            running -= 1;
            res.end();
        }
        return undefined;
    });
    return { off: null };
}

module.exports = { registerChatRoutes, offReason };
