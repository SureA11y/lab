'use strict';

const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const JSZip = require('jszip');
const { createSavedLibrary, savedDirFrom } = require('./saved-library');
const { registerSavedRoutes } = require('./saved-routes');
const files = require('./queue-files');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const SESSION = '2026-12-18T17-13-50';

let root;
let dir;
let batches;
let reportsRoot;
let server;
let origin;
let sessionState;

const config = (extra = {}) => ({
    version: 1,
    type: 'a11y-ui-src-config',
    url: 'https://shop.example/',
    state: { 'scenario-name': 'Checkout' },
    runSpec: {
        scenarioName: 'Checkout',
        actions: [
            { type: 'setPassword', selector: '#p', value: 'hunter2', valueMasked: true },
            { type: 'repeat', actions: [{ type: 'a11yScan' }] },
        ],
    },
    ...extra,
});

const report = (extra = {}) => ({
    reportVersion: 4,
    url: 'https://shop.example/',
    scenarioName: 'Checkout',
    timestamp: '2026-12-01T10:00:00.000Z',
    scans: [
        { url: 'https://shop.example/cart', summary: { failCount: 3, reviewCount: 1, passesCount: 9 }, screenshots: [{ dataUrl: 'images/aa.png' }] },
        { url: 'https://shop.example/pay', summary: { failCount: 2, reviewCount: 0, passesCount: 4 } },
    ],
    ...extra,
});

before(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-routes-'));
    dir = path.join(root, 'saved');
    reportsRoot = path.join(root, 'reports');
    batches = path.join(reportsRoot, 'batches');
    const app = express();
    app.use(express.json());
    registerSavedRoutes(app, createSavedLibrary({ dir, reportsRoot }), {
        queue: {
            sessionDir: (id) => (files.isSessionId(id) && files.readManifest(path.join(batches, id)) ? path.join(batches, id) : null),
            getState: () => ({ sessions: [{ id: SESSION, state: sessionState }] }),
        },
        logError: () => {},
    });
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
});

beforeEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(reportsRoot, { recursive: true, force: true });
    sessionState = 'finished';
});

async function call(url, body) {
    const res = await fetch(origin + url, body === undefined ? {} : {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    const json = (res.headers.get('content-type') || '').includes('json');
    return { status: res.status, headers: res.headers, body: json ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}

async function upload(payload, { name = 'Checkout 3.2', project = 'Shop', note = '', extra = {} } = {}) {
    const zip = new JSZip();
    zip.file('Checkout.a11y-report.json', typeof payload === 'string' ? payload : JSON.stringify(payload));
    zip.file('images/aa.png', PNG);
    for (const [at, content] of Object.entries(extra)) zip.file(at, content);
    const res = await fetch(`${origin}/saved/reports?${new URLSearchParams({ name, project, note })}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/zip' },
        body: await zip.generateAsync({ type: 'nodebuffer' }),
    });
    return { status: res.status, body: await res.json() };
}

function writeBatch({ inlineLink = false } = {}) {
    const folder = path.join(batches, SESSION);
    fs.mkdirSync(path.join(folder, 'images'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'images', 'aa.png'), PNG);
    fs.writeFileSync(path.join(folder, 'images', 'old.png'), PNG);
    let shoes = report({ scenarioName: 'Shoes' });
    if (inlineLink) {
        fs.mkdirSync(path.join(reportsRoot, 'evidence', 'run_1'), { recursive: true });
        fs.writeFileSync(path.join(reportsRoot, 'evidence', 'run_1', 'el.png'), PNG);
        shoes = report({ scenarioName: 'Shoes', scans: [{ url: 'https://shop.example/', screenshots: [{ publicUrl: '/reports/evidence/run_1/el.png' }] }] });
    }
    fs.writeFileSync(path.join(folder, 'Shoes.json'), JSON.stringify(shoes));
    fs.writeFileSync(path.join(folder, 'Shoes-old.json'), JSON.stringify(report({ scans: [{ url: 'x', a: 'images/old.png' }] })));
    files.writeManifest(folder, {
        type: files.MANIFEST_TYPE,
        version: 1,
        id: SESSION,
        name: 'All products',
        startedAt: '2026-12-18T16:13:50.000Z',
        finishedAt: '2026-12-18T16:20:00.000Z',
        items: [
            { id: 'a', name: 'Shoes', url: 'https://shop.example/shoes', status: 'done', file: 'Shoes.json', scans: 2, findings: { fail: 5, cantTell: 1, pass: 13 }, config: config(), row: 1, runFolders: ['evidence/run_1'], versions: [{ file: 'Shoes-old.json' }] },
            { id: 'b', name: 'Bags', url: 'https://shop.example/bags', status: 'error', file: null, error: 'Timed out', config: config(), row: 2 },
        ],
    });
    return folder;
}

const foldersOf = () => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);

describe('the folder', () => {
    test('is A11Y_SAVED_DIR, else one in the home folder', () => {
        assert.equal(savedDirFrom({}, '/home/me'), path.join('/home/me', 'surea11y-saved'));
        assert.equal(savedDirFrom({ A11Y_SAVED_DIR: '~/kept' }, '/home/me'), path.join('/home/me', 'kept'));
        assert.equal(savedDirFrom({ A11Y_SAVED_DIR: '/data/kept' }, '/home/me'), path.resolve('/data/kept'));
    });

    test('is not made until something is saved', async () => {
        const { status, body } = await call('/saved');
        assert.equal(status, 200);
        assert.deepEqual(body, { dir, bytes: 0, entries: [] });
        assert.equal(fs.existsSync(dir), false);
    });

    test('lists a folder copied in by hand and ignores any other', async () => {
        await upload(report());
        const [id] = foldersOf();
        fs.cpSync(path.join(dir, id), path.join(dir, 'copied-from-elsewhere'), { recursive: true });
        fs.mkdirSync(path.join(dir, 'something-else'));
        fs.writeFileSync(path.join(dir, 'something-else', 'saved.json'), '{"type":"other"}');
        const { body } = await call('/saved');
        assert.deepEqual(body.entries.map((e) => e.id).sort(), [id, 'copied-from-elsewhere'].sort());
    });
});

describe('saving a report', () => {
    test('keeps its data, pictures and configuration, and says what is in it', async () => {
        const { status, body } = await upload(report({ config: config() }), { note: 'Before the redesign' });
        assert.equal(status, 200);
        assert.equal(body.kind, 'report');
        assert.equal(body.name, 'Checkout 3.2');
        assert.equal(body.project, 'Shop');
        assert.equal(body.note, 'Before the redesign');
        assert.equal(body.ranAt, '2026-12-01T10:00:00.000Z');
        assert.deepEqual(body.summary, { scans: 2, findings: { fail: 5, cantTell: 1, pass: 13 }, cancelled: false, pages: 2 });
        assert.equal(body.pages, undefined);
        assert.ok(body.bytes > 0);
        assert.deepEqual(fs.readdirSync(path.join(dir, body.id)).sort(), ['Checkout-3.2.a11y-config.json', 'Checkout-3.2.a11y-report.json', 'images', 'saved.json']);
        const picture = await call(`/saved/entries/${body.id}/files/images/aa.png`);
        assert.deepEqual(picture.body, PNG);
        assert.match(picture.headers.get('content-security-policy'), /sandbox/);
    });

    test('writes no hidden value', async () => {
        const { body } = await upload(report({ config: config() }));
        assert.doesNotMatch(fs.readFileSync(path.join(dir, body.id, body.configFile), 'utf8'), /hunter2/);
    });

    test('leaves out a package\'s pages, scripts and paths that climb out', async () => {
        const { body } = await upload(report(), { extra: { 'Checkout.html': '<script>1</script>', 'images/x.html': 'x', '../../out.png': PNG, 'images/../../out2.png': PNG } });
        assert.deepEqual(fs.readdirSync(path.join(dir, body.id, 'images')), ['aa.png']);
        assert.equal(fs.readdirSync(path.join(dir, body.id)).some((f) => f.endsWith('.html')), false);
        assert.deepEqual(fs.readdirSync(root).sort(), ['saved']);
    });

    test('refused, leaves nothing behind', async () => {
        for (const [payload, details, status] of [['{', {}, 400], [{ no: 'scans' }, {}, 400], [report(), { name: ' ' }, 400], [report(), { name: 'x'.repeat(201) }, 400]]) {
            assert.equal((await upload(payload, details)).status, status);
        }
        assert.deepEqual(foldersOf(), []);
        const res = await fetch(`${origin}/saved/reports?name=x`, { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: 'not a zip' });
        assert.equal(res.status, 400);
    });

    test('two under one name are two entries', async () => {
        const [a, b] = await Promise.all([upload(report()), upload(report())]);
        assert.notEqual(a.body.id, b.body.id);
        assert.equal((await call('/saved')).body.entries.length, 2);
    });
});

describe('saving a workflow', () => {
    test('counts its steps, those inside others too', async () => {
        const { status, body } = await call('/saved/workflows', { config: config({ batch: { rows: [{ name: 'A', url: 'https://a.example/' }, { name: 'B' }] } }), name: 'Checkout' });
        assert.equal(status, 200);
        assert.equal(body.kind, 'workflow');
        assert.deepEqual(body.summary, { steps: 3, rows: 2, url: 'https://shop.example/' });
        const { body: saved } = await call(`/saved/entries/${body.id}/files/${body.file}`);
        assert.equal(saved.type, 'a11y-ui-src-config');
        assert.equal(JSON.stringify(saved).includes('hunter2'), false);
    });

    test('refuses what is not one', async () => {
        assert.equal((await call('/saved/workflows', { config: { a: 1 }, name: 'x' })).status, 400);
    });
});

describe('saving from the queue', () => {
    test('a batch keeps each run\'s active result and none of its other versions', async () => {
        writeBatch();
        const { status, body } = await call('/saved/from-queue', { sessionId: SESSION, name: 'All products', project: 'Shop' });
        assert.equal(status, 200);
        assert.equal(body.kind, 'batch');
        assert.deepEqual(body.summary, { runs: 1, withoutResult: 1, scans: 2, findings: { fail: 5, cantTell: 1, pass: 13 }, pages: 2 });
        const at = path.join(dir, body.id);
        assert.deepEqual(fs.readdirSync(path.join(at, 'images')), ['aa.png']);
        assert.equal(fs.existsSync(path.join(at, 'Shoes-old.json')), false);
        assert.equal(files.readManifest(at).items[0].versions, undefined);
        assert.ok(fs.existsSync(path.join(at, body.configFile)));
        const { body: { runs } } = await call(`/saved/entries/${body.id}/runs`);
        assert.deepEqual(runs.map((r) => [r.name, r.file, r.error]), [['Shoes', 'Shoes.json', null], ['Bags', null, 'Timed out']]);
    });

    test('waits for a running batch', async () => {
        writeBatch();
        sessionState = 'running';
        assert.equal((await call('/saved/from-queue', { sessionId: SESSION, name: 'x' })).status, 409);
        assert.equal((await call('/saved/from-queue', { sessionId: SESSION, itemId: 'a', name: 'x' })).status, 200);
    });

    test('a run becomes a report that outlives the batch', async () => {
        const folder = writeBatch();
        const { body } = await call('/saved/from-queue', { sessionId: SESSION, itemId: 'a', name: 'Shoes' });
        fs.rmSync(folder, { recursive: true });
        assert.equal(body.kind, 'report');
        assert.equal((await call(`/saved/entries/${body.id}/files/${body.file}`)).body.scenarioName, 'Shoes');
        assert.deepEqual((await call(`/saved/entries/${body.id}/files/images/aa.png`)).body, PNG);
    });

    test('pictures an older batch only links to are copied', async () => {
        writeBatch({ inlineLink: true });
        const { body } = await call('/saved/from-queue', { sessionId: SESSION, itemId: 'a', name: 'Shoes' });
        fs.rmSync(reportsRoot, { recursive: true });
        const { body: saved } = await call(`/saved/entries/${body.id}/files/${body.file}`);
        const picture = saved.scans[0].screenshots[0].publicUrl;
        assert.match(picture, /^images\//);
        assert.deepEqual((await call(`/saved/entries/${body.id}/files/${picture}`)).body, PNG);
    });

    test('says when the batch or the result is not there', async () => {
        assert.equal((await call('/saved/from-queue', { sessionId: '../../etc', name: 'x' })).status, 404);
        writeBatch();
        assert.equal((await call('/saved/from-queue', { sessionId: SESSION, itemId: 'b', name: 'x' })).status, 404);
    });

    test('a run of a saved batch is saved on its own, the batch staying whole', async () => {
        writeBatch();
        const { body: batch } = await call('/saved/from-queue', { sessionId: SESSION, name: 'All' });
        const { status, body } = await call(`/saved/entries/${batch.id}/runs/a/save`, { name: 'Shoes alone' });
        assert.equal(status, 200);
        assert.equal(body.kind, 'report');
        assert.equal((await call(`/saved/entries/${batch.id}/runs`)).body.runs.length, 2);
    });
});

describe('finding and changing entries', () => {
    test('search reads names, projects, notes and page addresses, every word of it', async () => {
        const { body: a } = await upload(report(), { name: 'Autumn', note: 'signed off' });
        const { body: b } = await upload(report({ scans: [{ url: 'https://other.example/help' }] }), { name: 'Winter', project: 'Docs' });
        const ids = async (q) => (await call(`/saved/search?q=${encodeURIComponent(q)}`)).body.ids;
        assert.deepEqual(await ids('autumn'), [a.id]);
        assert.deepEqual(await ids('SIGNED shop'), [a.id]);
        assert.deepEqual(await ids('other.example/help'), [b.id]);
        assert.deepEqual(await ids('autumn docs'), []);
        assert.equal((await ids('')).length, 2);
    });

    test('details change from the revision last seen only', async () => {
        const { body } = await upload(report());
        const change = { name: 'Renamed', project: '', note: 'n', revision: 1 };
        const first = await call(`/saved/entries/${body.id}/details`, change);
        assert.equal(first.body.name, 'Renamed');
        assert.equal(first.body.revision, 2);
        assert.equal((await call(`/saved/entries/${body.id}/details`, change)).status, 409);
        assert.equal((await call('/saved')).body.entries[0].name, 'Renamed');
    });

    test('several take a project at once', async () => {
        const { body: a } = await upload(report());
        const { body: b } = await upload(report());
        const { body } = await call('/saved/project', { ids: [a.id, b.id, 'gone'], project: 'New' });
        assert.deepEqual(body, { changed: [a.id, b.id], missing: 1 });
        assert.deepEqual((await call('/saved')).body.entries.map((e) => e.project), ['New', 'New']);
    });

    test('delete removes the folders and nothing else', async () => {
        const { body: a } = await upload(report());
        const { body: b } = await upload(report());
        const { body } = await call('/saved/delete', { ids: [a.id, '..', '../reports', 'gone'] });
        assert.deepEqual(body, { deleted: [a.id], failed: [] });
        assert.deepEqual(foldersOf(), [b.id]);
        assert.equal((await call('/saved/delete', {})).status, 400);
    });

    test('files outside what an entry offers are refused', async () => {
        const { body } = await upload(report());
        for (const at of ['saved.json', '..%2F..%2Fx.json', 'images/..%2Fsaved.json', 'nope.json']) {
            assert.equal((await call(`/saved/entries/${body.id}/files/${at}`)).status, 404, at);
        }
    });
});

describe('downloading', () => {
    const namesIn = async (buffer) => Object.values((await JSZip.loadAsync(buffer)).files).filter((f) => !f.dir).map((f) => f.name).sort();

    test('one entry is a package, without what the library keeps of it', async () => {
        const { body } = await upload(report({ config: config() }));
        const { body: zip, headers } = await call(`/saved/entries/${body.id}/download`);
        assert.match(headers.get('content-disposition'), /Checkout-3\.2\.zip/);
        assert.deepEqual(await namesIn(zip), ['Checkout-3.2.a11y-config.json', 'Checkout-3.2.a11y-report.json', 'images/aa.png']);
    });

    test('one run of a batch is its own package', async () => {
        writeBatch();
        const { body } = await call('/saved/from-queue', { sessionId: SESSION, name: 'All' });
        const { body: zip } = await call(`/saved/entries/${body.id}/download?run=a`);
        assert.deepEqual(await namesIn(zip), ['Shoes.a11y-config.json', 'Shoes.json', 'images/aa.png']);
    });

    test('several are one zip of each one\'s own download, names kept apart', async () => {
        const { body: a } = await upload(report());
        const { body: b } = await upload(report());
        const { body: w } = await call('/saved/workflows', { config: config(), name: 'Flow' });
        const res = await fetch(`${origin}/saved/download.zip`, { method: 'POST', body: new URLSearchParams({ ids: JSON.stringify([a.id, b.id, w.id]) }) });
        assert.equal(res.status, 200);
        const outer = Buffer.from(await res.arrayBuffer());
        assert.deepEqual(await namesIn(outer), ['Checkout-3.2-2.zip', 'Checkout-3.2.zip', 'Flow.a11y-config.json']);
        const inner = await (await JSZip.loadAsync(outer)).file('Checkout-3.2-2.zip').async('nodebuffer');
        assert.deepEqual(await namesIn(inner), ['Checkout-3.2.a11y-report.json', 'images/aa.png']);
    });
});
