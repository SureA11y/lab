'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { buildReportDigest } = require('../../shared/report-digest');
const { createAgents } = require('./agents');
const claude = require('./claude-code');
const { registerChatRoutes, offReason } = require('./chat-routes');
const { readLibrary } = require('./library');
const { startToolServer } = require('./tool-server');

const digest = buildReportDigest([{ id: 's1', label: 'Home', url: 'https://example.com/', canonical: { findings: [
    { ruleId: 'wcag-1.1.1', title: 'Images', outcome: 'fail', severity: 'serious', occurrences: [{ occurrenceId: 'occ_abc', target: ['img'], html: '<img>' }] },
] } }], { title: 'Shop' });

let folder;
let server;
let base;
const serve = async (options) => {
    const app = express();
    app.use(express.json());
    registerChatRoutes(app, options);
    const listening = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    return { listening, url: `http://127.0.0.1:${listening.address().port}` };
};
const post = (url, body, options = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...options.headers }, body: JSON.stringify(body), signal: options.signal });
const eventsOf = async (res) => (await res.text()).trim().split('\n').map((line) => JSON.parse(line));
const ask = async (text, earlier = [], options) => {
    const { reportId } = await (await post(`${base}/api/chat/report`, digest)).json();
    return post(`${base}/api/chat/message`, { reportId, messages: [...earlier, { role: 'user', text }] }, options);
};

before(async () => {
    process.env.A11Y_AGENT_CLAUDE = path.join(__dirname, '..', '..', 'test-support', 'agent-command.js');
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-routes-'));
    fs.mkdirSync(path.join(folder, 'skills', 'triage'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'skills', 'triage', 'SKILL.md'), '---\ndescription: Priorities\n---\nCheckout first');
    process.env.XDG_CONFIG_HOME = folder;
    process.env.APPDATA = folder;
    ({ listening: server, url: base } = await serve({ wanted: true, library: () => readLibrary(folder) }));
});
after(() => {
    delete process.env.A11Y_AGENT_CLAUDE;
    delete process.env.XDG_CONFIG_HOME;
    delete process.env.APPDATA;
    server.closeAllConnections();
    server.close();
    fs.rmSync(folder, { recursive: true, force: true });
});

test('it is off when turned off, and when others could reach it', async () => {
    assert.match(offReason({ wanted: false, host: '127.0.0.1' }), /A11Y_AGENT=0/);
    assert.match(offReason({ wanted: true, host: '0.0.0.0' }), /127\.0\.0\.1 only/);
    assert.equal(offReason({ wanted: true, host: 'localhost' }), null);
    const { listening, url } = await serve({ wanted: false });
    assert.equal((await (await fetch(`${url}/api/chat/state`)).json()).enabled, false);
    assert.equal((await post(`${url}/api/chat/report`, digest)).status, 404);
    listening.close();
});

test('the state names the agent and the account', async () => {
    const state = await (await fetch(`${base}/api/chat/state`)).json();
    assert.equal(state.ready, true);
    assert.equal(state.account, 'reader@example.com, Team plan');
    assert.equal(state.agent, 'Claude');
});

test('signed out, it says what to do', async () => {
    process.env.TEST_AGENT_SIGNED_OUT = '1';
    try {
        const state = await (await fetch(`${base}/api/chat/state`)).json();
        assert.equal(state.ready, false);
        assert.match(state.problem, /sign in/);
    } finally {
        delete process.env.TEST_AGENT_SIGNED_OUT;
    }
});

test('an answer streams, uses the tools and says which skills it read', async () => {
    const events = await eventsOf(await ask('What first?', [{ role: 'user', text: 'Hello' }, { role: 'assistant', text: 'Hi' }]));
    assert.ok(events.some((e) => e.type === 'use' && /findings/.test(e.words)));
    assert.ok(events.some((e) => e.type === 'text'));
    const done = events.at(-1);
    assert.equal(done.type, 'done');
    assert.match(done.text, /\(#occ_abc\)/);
    assert.match(done.text, /earlier messages: 1/);
    assert.match(done.text, /skill: Checkout first/);
    assert.deepEqual(done.skills, ['triage']);
    const { seconds, ...usage } = done.usage;
    assert.deepEqual(usage, { read: 2000, reused: 1500, written: 80, steps: 1 });
    assert.ok(seconds > 0);
});

test('a problem of the agent is the answer\'s', async () => {
    const last = (await eventsOf(await ask('fail'))).at(-1);
    assert.deepEqual([last.type, last.problem], ['failed', 'The plan has reached its limit']);
});

test('leaving the page ends the agent\'s command', async () => {
    const stop = new AbortController();
    let ended;
    const agent = { ...claude, ask: (request) => { const reply = claude.ask(request); ended = reply; return reply; } };
    const agents = createAgents({ agents: { claude: agent }, file: path.join(folder, 'one.json') });
    const { listening, url } = await serve({ wanted: true, agents, library: () => readLibrary(folder) });
    const { reportId } = await (await post(`${url}/api/chat/report`, digest)).json();
    const res = await post(`${url}/api/chat/message`, { reportId, messages: [{ role: 'user', text: 'wait' }] }, { signal: stop.signal });
    await res.body.getReader().read();
    stop.abort();
    assert.equal((await ended).problem, 'Stopped');
    listening.closeAllConnections();
    listening.close();
});

test('a version that refuses the mark on the report is asked again without it', async () => {
    process.env.TEST_AGENT_REFUSES_MARKS = '1';
    try {
        assert.equal((await eventsOf(await ask('What first?'))).at(-1).type, 'done');
    } finally {
        delete process.env.TEST_AGENT_REFUSES_MARKS;
    }
});

test('the model and the effort chosen are the ones used, until given back', async () => {
    const put = async (body) => (await fetch(`${base}/api/chat/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
    assert.deepEqual(await (await put({ models: { claude: 'haiku' }, efforts: { claude: 'low' } })).json(), { agent: 'claude', models: { claude: 'haiku' }, efforts: { claude: 'low' } });
    assert.match((await eventsOf(await ask('What first?'))).at(-1).text, /model: haiku, effort: low/);
    await put({ models: { claude: null }, efforts: { claude: null } });
    assert.match((await eventsOf(await ask('What first?'))).at(-1).text, /model: usual, effort: usual/);
    for (const wrong of [{ agent: 'other' }, { models: { claude: '--x' } }, { efforts: { claude: 'huge' } }]) assert.ok((await put(wrong)).status >= 400);
});

test('the settings say what goes with every message and what is read when needed', async () => {
    const { reportId } = await (await post(`${base}/api/chat/report`, digest)).json();
    const settings = await (await fetch(`${base}/api/chat/settings?report=${reportId}`)).json();
    assert.deepEqual(settings.agents.map((a) => a.id), ['claude', 'chatgpt']);
    assert.deepEqual(settings.carried.always.map((p) => p.what), ['report', 'rules', 'lists']);
    assert.deepEqual(settings.carried.skills.map((s) => s.id), ['triage']);
    const without = await (await fetch(`${base}/api/chat/settings`)).json();
    assert.deepEqual(without.carried.always.map((p) => p.what), ['rules', 'lists']);
});

test('only an agent signed in to from the lab can be signed in here', async () => {
    const status = await (await fetch(`${base}/api/chat/agents/chatgpt`)).json();
    assert.deepEqual([status.ready, status.signsIn], [false, true]);
    assert.equal((await post(`${base}/api/chat/agents/claude/sign-in`, {})).status, 409);
    assert.equal((await fetch(`${base}/api/chat/agents/constructor`)).status, 404);
});

test('a report it no longer has is asked for again', async () => {
    const res = await post(`${base}/api/chat/message`, { reportId: 'gone', messages: [{ role: 'user', text: 'Hello' }] });
    assert.equal(res.status, 409);
});

test('what is not a message or a report is refused', async () => {
    assert.equal((await post(`${base}/api/chat/report`, { a: 1 })).status, 400);
    for (const messages of [undefined, [], [{ role: 'assistant', text: 'x' }], [{ role: 'user', text: ' ' }], [{ role: 'system', text: 'x' }]]) {
        assert.equal((await post(`${base}/api/chat/message`, { messages })).status, 400);
    }
});

test('only the lab\'s own page, by a name of this computer, is answered', async () => {
    assert.equal((await post(`${base}/api/chat/report`, digest, { headers: { Origin: 'chrome-extension://abc' } })).status, 403);
    assert.equal((await post(`${base}/api/chat/report`, digest, { headers: { Origin: base } })).status, 200);
    const status = await new Promise((resolve) => {
        http.get(`${base}/api/chat/state`, { headers: { Host: 'lab.example.com' } }, (res) => { res.resume(); resolve(res.statusCode); });
    });
    assert.equal(status, 403);
});

test('the tools answer only with their token', async () => {
    const tools = await startToolServer([]);
    const call = (headers) => fetch(tools.url, { method: 'POST', headers, body: JSON.stringify({ id: 1, method: 'ping' }) });
    assert.equal((await call({})).status, 403);
    assert.equal((await call({ Authorization: `Bearer ${tools.token}`, Origin: 'http://x' })).status, 403);
    assert.equal((await call({ Authorization: `Bearer ${tools.token}` })).status, 200);
    tools.close();
});

test('a .cmd file goes through the shell quoted, and never with what could leave the quotes', () => {
    assert.deepEqual(claude.commandFor('C:\\a b\\claude.cmd', ['-p']), { command: '"C:\\a b\\claude.cmd" "-p"', args: [], shell: true });
    assert.throws(() => claude.commandFor('claude.cmd', ['a"b']), /safely/);
});

test('what is saved is read only when the message asks for it, and only its scope', async (t) => {
    const listed = [{ id: 'a-shop', kind: 'workflow', name: 'Shop flow', project: 'Shop', savedAt: '2026-01-01' }, { id: 'b-bank', kind: 'workflow', name: 'Bank flow', project: 'Bank', savedAt: '2026-01-02' }];
    const { listening, url } = await serve({ wanted: true, library: () => readLibrary(folder), savedLibrary: { list: async () => ({ entries: listed }), search: async () => [] } });
    t.after(() => { listening.closeAllConnections(); listening.close(); });
    const { reportId } = await (await post(`${url}/api/chat/report`, { kind: 'saved', entries: 'ignored' })).json();
    const send = (saved, id = reportId) => post(`${url}/api/chat/message`, { reportId: id, messages: [{ role: 'user', text: 'what is saved' }], ...(saved ? { saved } : {}) });
    assert.equal((await send(null)).status, 400);
    assert.equal((await send({ project: 7 })).status, 400);
    const [done] = (await eventsOf(await send({ project: 'Shop' }))).slice(-1);
    assert.match(done.text, /Shop flow/);
    assert.doesNotMatch(done.text, /Bank/);
    const other = await (await post(`${url}/api/chat/report`, digest)).json();
    const [without] = (await eventsOf(await send(null, other.reportId))).slice(-1);
    assert.match(without.text, /no tool to look in saved\nnot told/);
    assert.equal((await fetch(`${url}/api/chat/settings?report=${reportId}`)).status, 200);
});
