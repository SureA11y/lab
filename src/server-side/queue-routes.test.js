'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const JSZip = require('jszip');
const files = require('./queue-files');

const { createRunQueue } = require('./run-queue');
const { registerQueueRoutes, resolveQueueBaseDir } = require('./queue-routes');

let reportsRoot;
let baseDir;
let server;
let origin;
let pending;

before(async () => {
    reportsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-routes-'));
    baseDir = path.join(reportsRoot, 'batches');
    pending = [];
    const queue = createRunQueue({
        baseDir,
        executeRun: () => new Promise((resolve) => pending.push(resolve)),
        validateUrl: (u) => { if (!/^https?:\/\//.test(String(u))) throw new Error('Invalid url'); },
        logError: () => {},
    });
    queue.init();
    // These tests follow one run at a time.
    queue.setConcurrency(1);

    const app = express();
    app.use(express.json());
    app.use('/reports', express.static(reportsRoot, { dotfiles: 'deny', index: false }));
    registerQueueRoutes(app, queue, { reportsRoot, baseDir, logError: () => {} });

    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
    server.close();
    fs.rmSync(reportsRoot, { recursive: true, force: true });
});

async function api(method, url, body) {
    const res = await fetch(origin + url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
    });
    const type = res.headers.get('content-type') || '';
    return { status: res.status, body: type.includes('json') ? await res.json() : await res.arrayBuffer(), headers: res.headers };
}

async function waitForState(check) {
    const deadline = Date.now() + 2000;
    for (;;) {
        const { body } = await api('GET', '/queue');
        if (check(body)) return body;
        if (Date.now() > deadline) throw new Error('Timed out waiting for the queue');
        await new Promise((r) => setTimeout(r, 5));
    }
}

// A batch's runs, from the paged endpoint GET /queue gives in itemsUrl.
async function itemsOf(sessionId, query = '') {
    return (await api('GET', `/queue/sessions/${sessionId}/items${query}`)).body;
}
const runningNamed = (name) => (s) => (s.sessions[0].active || []).some((i) => i.name === name);

const run = (name) => ({ run: { url: 'https://example.com/', scenarioName: name, actions: [{ type: 'a11yScan' }] } });

describe('queue routes', () => {
    test('queues, runs, links each result and zips the session', async () => {
        const added = await api('POST', '/queue/items', { items: [run('Product v2.3'), run('Product v2.4')], name: 'Product' });
        assert.equal(added.status, 200);
        const { sessionId } = added.body;

        let state = (await api('GET', '/queue')).body;
        assert.equal(state.sessions[0].name, 'Product');
        assert.equal(state.concurrency, 1);
        assert.equal(state.maxConcurrency, 8);
        assert.equal(state.sessions[0].zipUrl, `/queue/sessions/${sessionId}/download.zip`);
        assert.equal(state.sessions[0].zipName, `Product-queue-${sessionId}.zip`);
        assert.equal(state.sessions[0].manifestUrl, `/reports/batches/${sessionId}/batch.json`);

        pending.shift()({ status: 'done', payload: { scans: [{}], findings: { fail: [], cantTell: [] } } });
        await waitForState(runningNamed('Product v2.4'));
        pending.shift()({ status: 'done', payload: { scans: [{}, {}], findings: { fail: [], cantTell: [] } } });
        state = await waitForState((s) => s.sessions[0].state === 'finished');
        assert.equal(state.sessions[0].items, undefined, 'the queue gives each batch in summary');
        assert.equal(state.sessions[0].itemsUrl, `/queue/sessions/${sessionId}/items`);
        assert.equal(state.sessions[0].hasResults, true);
        assert.equal(state.sessions[0].scans, 3);
        assert.deepEqual(state.sessions[0].recent.map((i) => [i.name, i.status]).sort(), [['Product v2.3', 'done'], ['Product v2.4', 'done']]);

        const [first, second] = (await itemsOf(sessionId)).items;
        assert.equal(first.fileUrl, `/reports/batches/${sessionId}/Product-v2.3.json`);
        const saved = await api('GET', second.fileUrl);
        assert.equal(saved.status, 200);
        assert.equal(saved.body.scans.length, 2);

        const zip = await api('GET', state.sessions[0].zipUrl);
        assert.equal(zip.status, 200);
        assert.equal(zip.headers.get('content-type'), 'application/zip');
        assert.match(zip.headers.get('content-disposition'), new RegExp(`"Product-queue-${sessionId}\\.zip"`));
        const entries = Object.keys((await JSZip.loadAsync(zip.body)).files).filter((n) => !/^(HOW-TO-READ\.html|AGENTS\.md|agent\/)/.test(n)).sort();
        assert.deepEqual(entries, ['Product-v2.3.json', 'Product-v2.4.json', 'batch.json']);
    });

    test('a batch\'s runs come a page at a time, by status if asked', async () => {
        const added = await api('POST', '/queue/items', { items: ['a', 'b', 'c', 'd', 'e'].map(run), name: 'Paged' });
        const id = added.body.sessionId;
        const first = await itemsOf(id, '?offset=0&limit=2');
        assert.deepEqual([first.total, first.offset, first.limit], [5, 0, 2]);
        assert.deepEqual(first.items.map((i) => i.name), ['a', 'b']);
        assert.deepEqual((await itemsOf(id, '?offset=4&limit=2')).items.map((i) => i.name), ['e']);
        const waiting = await itemsOf(id, '?status=waiting');
        assert.deepEqual(waiting.items.map((i) => i.name), ['b', 'c', 'd', 'e']);
        assert.equal((await api('GET', '/queue/sessions/2020-01-01T00-00-00/items')).status, 404);
        await api('POST', '/queue/cancel');
        pending.shift()({ status: 'cancelled', payload: null });
        await waitForState((s) => s.sessions[0].state !== 'running');
    });

    test('a running run\'s progress can be read, with its file\'s URL once saved', async () => {
        const added = await api('POST', '/queue/items', { items: [run('Watched')] });
        const itemId = added.body.itemIds[0];
        const live = await api('GET', `/queue/items/${itemId}/progress?since=0`);
        assert.equal(live.status, 200);
        assert.equal(live.body.status, 'running');
        assert.equal(live.body.fileUrl, null);
        pending.shift()({ status: 'done', payload: { scans: [{}], findings: { fail: [], cantTell: [] } } });
        await waitForState((s) => s.sessions[0].state === 'finished');
        const done = await api('GET', `/queue/items/${itemId}/progress?since=0`);
        assert.equal(done.body.status, 'done');
        assert.equal(done.body.fileUrl, `/reports/batches/${added.body.sessionId}/Watched.json`);
        assert.equal((await api('GET', '/queue/items/nope/progress')).status, 404);
    });

    test('a batch zips as a report package, and each run as its own: its result and only its pictures', async () => {
        const shot = (byte) => ({ scans: [{ screenshots: [{ name: 'Main', dataUrl: `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, byte, 0xff, 0xd9]).toString('base64')}` }] }], findings: { fail: [], cantTell: [] } });
        const added = await api('POST', '/queue/items', { items: [run('Home'), run('Cart')], name: 'Shop' });
        pending.shift()({ status: 'done', payload: shot(1) });
        await waitForState(runningNamed('Cart'));
        pending.shift()({ status: 'done', payload: shot(2) });
        const state = await waitForState((s) => s.sessions[0].state === 'finished');
        const session = { ...state.sessions.find((x) => x.id === added.body.sessionId), items: (await itemsOf(added.body.sessionId)).items };

        const all = await JSZip.loadAsync((await api('GET', session.zipUrl)).body);
        const images = Object.keys(all.files).filter((n) => n.startsWith('images/') && !all.files[n].dir);
        assert.equal(images.length, 2);
        for (const file of ['HOW-TO-READ.html', 'AGENTS.md', 'agent/SKILL.md', 'agent/batch.md', 'agent/criteria.md', 'agent/report.schema.json']) assert.ok(all.file(file), file);
        const batchGuide = await all.file('HOW-TO-READ.html').async('string');
        assert.match(batchGuide, /<title>How to read this batch<\/title>/);
        assert.match(batchGuide, /<td>Home<\/td><td>[^<]*<\/td><td>completed<\/td>/);
        assert.match(batchGuide, /<h2 id="what-to-do-next">/);
        assert.doesNotMatch(batchGuide, /\{\{/);
        const skill = await all.file('agent/SKILL.md').async('string');
        assert.match(skill, /^---\nname: read-accessibility-batch\n/);
        assert.match(skill, /in batch\.md, or in the JSON/);
        assert.doesNotMatch(skill, /report\.md|\{\{/);
        assert.match(skill, /\| `\.\.\/images\/` \| Pictures of the pages and of the elements found, shared by the results\. \|/);
        assert.match(await all.file('AGENTS.md').async('string'), /a report as JSON, and `images\/` holds their\s+pictures\./);
        assert.match(await all.file('agent/batch.md').async('string'), /## Run 1: Home\n\nStatus: completed\n[\s\S]*## Run 2: Cart\n/);

        const [home] = session.items;
        assert.equal(home.zipUrl, `/queue/sessions/${session.id}/items/${home.id}/download.zip`);
        assert.equal(home.zipName, 'Home.zip');
        const own = await api('GET', home.zipUrl);
        assert.match(own.headers.get('content-disposition'), /"Home\.zip"/);
        const zip = await JSZip.loadAsync(own.body);
        const entries = Object.keys(zip.files).filter((n) => !zip.files[n].dir && !/^(HOW-TO-READ\.html|AGENTS\.md|agent\/)/.test(n)).sort();
        const named = JSON.parse(await zip.file('Home.json').async('string')).scans[0].screenshots[0].dataUrl;
        assert.deepEqual(entries, ['Home.json', named], 'its result and its one picture, not Cart\'s');
        for (const file of ['HOW-TO-READ.html', 'AGENTS.md', 'agent/SKILL.md', 'agent/report.md', 'agent/report.schema.json']) assert.ok(zip.file(file), file);
        const guide = await zip.file('HOW-TO-READ.html').async('string');
        assert.match(guide, /<title>How to read this report<\/title>/);
        assert.match(guide, /<td><code>Home\.json<\/code><\/td>/);
        assert.match(guide, /<td><code>images\/<\/code><\/td>/);
        assert.doesNotMatch(guide, /\{\{|Home\.html/);
        assert.match(await zip.file('AGENTS.md').async('string'), /`Home\.json` as data, and `images\/`\./);
        assert.equal((await api('GET', `/queue/sessions/${session.id}/items/nope/download.zip`)).status, 404);
    });

    test('a batch keeps its configuration beside its results, and each run\'s in its result and its own zip', async () => {
        const runConfig = (name) => ({ version: 1, type: 'a11y-ui-src-config', state: { 'scenario-name': name, 'actions-workflow': [{ type: 'setPassword', valueMasked: true, value: 'hunter2' }] } });
        const batchConfig = { ...runConfig('Shop'), batch: { rows: [{ name: 'Home' }], enabled: true } };
        const added = await api('POST', '/queue/items', { items: [{ ...run('Home'), config: runConfig('Home') }], name: 'Shop', config: batchConfig });
        pending.shift()({ status: 'done', payload: { scans: [{}], findings: { fail: [], cantTell: [] } } });
        const state = await waitForState((s) => s.sessions.find((x) => x.id === added.body.sessionId)?.state === 'finished');
        const session = { ...state.sessions.find((x) => x.id === added.body.sessionId), items: (await itemsOf(added.body.sessionId)).items };

        const dir = path.join(baseDir, session.id);
        const saved = JSON.parse(fs.readFileSync(path.join(dir, 'Shop.a11y-config.json'), 'utf8'));
        assert.deepEqual(saved.batch, batchConfig.batch);
        assert.ok(!JSON.stringify(saved).includes('hunter2'), 'a masked value never reaches disk');
        assert.equal(files.readManifest(dir).configFile, 'Shop.a11y-config.json');
        assert.equal(session.items.length, 1, 'the configuration is not taken for a result');
        assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'Home.json'), 'utf8')).config.state['scenario-name'], 'Home');

        const all = await JSZip.loadAsync((await api('GET', session.zipUrl)).body);
        assert.ok(all.file('Shop.a11y-config.json'));
        const own = await JSZip.loadAsync((await api('GET', session.items[0].zipUrl)).body);
        assert.equal(JSON.parse(await own.file('Home.a11y-config.json').async('string')).state['scenario-name'], 'Home');
    });

    test('a batch saved before its configuration was kept gets one rebuilt in its zip', async () => {
        const id = '2026-01-02T03-04-05';
        const dir = path.join(baseDir, id);
        fs.mkdirSync(dir, { recursive: true });
        files.writeManifest(dir, {
            type: files.MANIFEST_TYPE, version: 1, id, name: 'Old shop', startedAt: '2026-01-02T03:04:05.000Z', finishedAt: '2026-01-02T03:05:00.000Z',
            items: [{ id: 'a', name: 'v1', url: 'https://shop.test/v1', status: 'done', file: null, config: { version: 1, type: 'a11y-ui-src-config', state: {} } }],
        });
        const zip = await JSZip.loadAsync((await api('GET', `/queue/sessions/${id}/download.zip`)).body);
        const rebuilt = JSON.parse(await zip.file('Old-shop.a11y-config.json').async('string'));
        assert.deepEqual(rebuilt.batch.rows, [{ name: 'v1', url: 'https://shop.test/v1' }]);
        assert.equal(rebuilt.metadata.rebuiltFrom, 'batch.json');
    });

    test('zips leave out temporary files', async () => {
        const state = (await api('GET', '/queue')).body;
        const id = state.sessions[0].id;
        fs.writeFileSync(path.join(baseDir, id, '.half-written.json.1.tmp'), '{');
        const zip = await api('GET', `/queue/sessions/${id}/download.zip`);
        const entries = Object.keys((await JSZip.loadAsync(zip.body)).files);
        assert.ok(!entries.some((e) => e.startsWith('.')));
    });

    test('settings, cancel and resume answer with the right status codes', async () => {
        assert.equal((await api('POST', '/queue/settings', { concurrency: 2 })).body.concurrency, 2);
        assert.equal((await api('POST', '/queue/settings', { concurrency: 9 })).status, 400);
        assert.equal((await api('POST', '/queue/items/nope/cancel')).status, 404);
        assert.equal((await api('POST', '/queue/items/nope/run-next')).status, 404);
        assert.equal((await api('POST', '/queue/sessions/2020-01-01T00-00-00/resume')).status, 404);
        assert.equal((await api('POST', '/queue/cancel')).body.cancelled, 0);
    });

    test('a bad item rejects the request with its reason', async () => {
        const res = await api('POST', '/queue/items', { items: [{ run: { url: 'file:///etc/passwd', actions: [{ type: 'a11yScan' }] } }] });
        assert.equal(res.status, 400);
        assert.equal(res.body.error, 'Invalid url');
        assert.equal((await api('POST', '/queue/items', {})).status, 400);
    });

    test('delete removes a finished session, and refuses an unknown one', async () => {
        const id = (await api('GET', '/queue')).body.sessions[0].id;
        assert.deepEqual((await api('POST', `/queue/sessions/${id}/delete`)).body, { deleted: id });
        assert.equal(fs.existsSync(path.join(baseDir, id)), false);
        assert.equal((await api('POST', `/queue/sessions/${id}/delete`)).status, 404);
        assert.equal((await api('POST', '/queue/sessions/..%2F..%2Fetc/delete')).status, 404);
    });

    test('download refuses anything that is not a session id', async () => {
        for (const id of ['..', '..%2F..%2Fetc', 'not-a-session', '2020-01-01T00-00-00']) {
            assert.equal((await api('GET', `/queue/sessions/${id}/download.zip`)).status, 404, id);
        }
    });

    test('a finished batch takes a row run again, and a run deleted; not runs added', async () => {
        const saved = (name) => ({ ...run(name), config: { runSpec: run(name).run } });
        const { sessionId } = (await api('POST', '/queue/items', { items: [saved('Home'), saved('Cart'), saved('Shop')] })).body;
        for (const name of ['Home', 'Cart', 'Shop']) {
            await waitForState(runningNamed(name));
            pending.shift()({ status: 'done', payload: { scans: [{}], findings: { fail: [], cantTell: [] } } });
        }
        await waitForState((s) => s.sessions[0].state !== 'running');
        const [home] = (await itemsOf(sessionId)).items;

        // Runs are not added to a finished batch, as a workflow or a report.
        assert.equal((await api('POST', `/queue/sessions/${sessionId}/items`, { items: [run('More')] })).status, 404);
        assert.equal((await api('POST', `/queue/sessions/${sessionId}/reports`, { report: { scans: [{}] } })).status, 404);

        assert.equal((await api('POST', `/queue/sessions/${sessionId}/items/${home.id}/rerun`, {})).status, 200);
        await waitForState(runningNamed('Home'));
        pending.shift()({ status: 'done', payload: { scans: [{}, {}], findings: { fail: [], cantTell: [] } } });
        await waitForState((s) => s.sessions[0].state !== 'running');

        // The re-run's result waits beside the active one, for a choice.
        let waiting = (await itemsOf(sessionId)).items[0];
        assert.deepEqual([waiting.scans, waiting.candidate.scans, waiting.candidate.ranAgain], [1, 2, true]);
        assert.match(waiting.candidate.fileUrl, new RegExp(`/${sessionId}/`));
        assert.match(waiting.candidate.zipUrl, /download\.zip\?file=/);
        const candidateZip = await fetch(origin + waiting.candidate.zipUrl);
        assert.equal(candidateZip.status, 200);
        assert.ok(Object.keys((await JSZip.loadAsync(Buffer.from(await candidateZip.arrayBuffer()))).files).includes(waiting.candidate.file));
        assert.equal((await fetch(`${origin}/queue/sessions/${sessionId}/items/${home.id}/download.zip?file=batch.json`)).status, 404, 'only its own results');
        assert.equal((await api('POST', `/queue/sessions/${sessionId}/items/${home.id}/rerun`, {})).status, 409, 'not before the choice');
        assert.equal((await api('POST', `/queue/sessions/${sessionId}/items/${home.id}/keep`, { keep: 'maybe' })).status, 400);

        // Both kept: the new one as a version, made active, the old one let go.
        assert.equal((await api('POST', `/queue/sessions/${sessionId}/items/${home.id}/keep`, { keep: 'both' })).status, 200);
        waiting = (await itemsOf(sessionId)).items[0];
        assert.deepEqual([waiting.candidate, waiting.versions.length, waiting.versions[0].scans], [null, 1, 2]);
        assert.ok(waiting.versions[0].zipUrl);
        const newFile = waiting.versions[0].file;
        assert.equal((await api('POST', `/queue/sessions/${sessionId}/items/${home.id}/versions/activate`, { file: newFile })).status, 200);
        assert.equal((await api('POST', `/queue/sessions/${sessionId}/items/${home.id}/versions/delete`, { file: home.file })).status, 200);
        assert.equal((await api('POST', `/queue/sessions/${sessionId}/items/${home.id}/versions/delete`, { file: home.file })).status, 404, 'gone');

        const rows = (await itemsOf(sessionId)).items;
        assert.deepEqual(rows.map((i) => [i.name, i.status, i.scans, i.reruns, i.ranAgain, i.versions.length]),
            [['Home', 'done', 2, 1, true, 0], ['Cart', 'done', 1, 0, false, 0], ['Shop', 'done', 1, 0, false, 0]]);
        assert.ok(rows.every((i) => i.fileUrl));
        assert.equal(fs.existsSync(path.join(baseDir, sessionId, home.file)), false, 'the version let go is gone');

        // A run deleted from it: its row and result go, and its zip follows.
        const cart = rows[1];
        const deleted = await api('POST', `/queue/sessions/${sessionId}/items/${cart.id}/delete`);
        assert.equal(deleted.status, 200);
        assert.deepEqual([deleted.body.deleted, deleted.body.remaining], [cart.id, 2]);
        assert.deepEqual((await itemsOf(sessionId)).items.map((i) => i.name), ['Home', 'Shop']);
        assert.equal(fs.existsSync(path.join(baseDir, sessionId, cart.file)), false);
        const zip = await JSZip.loadAsync(Buffer.from(await (await fetch(`${origin}/queue/sessions/${sessionId}/download.zip`)).arrayBuffer()));
        assert.ok(!Object.keys(zip.files).some((name) => name.endsWith(cart.file)), 'not in the batch\'s zip');
        assert.equal((await api('POST', `/queue/sessions/${sessionId}/items/${cart.id}/delete`)).status, 404, 'gone');
        await api('POST', `/queue/sessions/${sessionId}/items/${home.id}/delete`);
        const [last] = (await itemsOf(sessionId)).items;
        const refused = await api('POST', `/queue/sessions/${sessionId}/items/${last.id}/delete`);
        assert.deepEqual([refused.status, refused.body.error], [409, 'This is the batch\'s only run. Delete the batch instead.']);
    });
});

describe('resolveQueueBaseDir', () => {
    test('keeps the queue folder inside the reports folder', () => {
        const root = path.join(os.tmpdir(), 'reports');
        const warn = () => {};
        assert.equal(resolveQueueBaseDir(root, undefined, { warn }), path.join(root, 'batches'));
        assert.equal(resolveQueueBaseDir(root, 'queue/runs', { warn }), path.join(root, 'queue', 'runs'));
        for (const outside of ['..', '../elsewhere', '/tmp/x', '.']) {
            assert.equal(resolveQueueBaseDir(root, outside, { warn }), path.join(root, 'batches'), outside);
        }
    });
});
