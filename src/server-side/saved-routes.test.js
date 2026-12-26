'use strict';

const KIT = /^(HOW-TO-READ\.html|AGENTS\.md|agent\/)/;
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
let queued;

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
            addItems: (items, about) => { queued = { items, ...about }; return { sessionId: 'new' }; },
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
    queued = null;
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
        assert.equal(savedDirFrom({ A11Y_SAVED_DIR: 'kept' }, '/home/me'), path.join(__dirname, '..', '..', 'kept'));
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
        assert.deepEqual(body.summary, { scans: 2, findings: { fail: 5, cantTell: 1, pass: 13 }, cancelled: false, reviewed: false, pages: 2 });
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

describe('saving a comparison', () => {
    const FILES = ['reports/01 Old.a11y-report.json', 'reports/02 New.a11y-report.json'];
    const arrangement = (extra = {}) => ({
        type: 'a11y-comparison', version: 1, context: 'time', order: null, document: { title: '', note: 'Two releases', generatedAt: null },
        reports: FILES.map((file, i) => ({ file, name: ['Old', 'New'][i] })), ...extra,
    });

    async function send(manifest = arrangement(), extra = {}, name = 'Release 3.2 against 3.1') {
        const zip = new JSZip();
        zip.file('comparison.json', JSON.stringify(manifest));
        zip.file('comparison.html', '<script>1</script>');
        for (const file of FILES) zip.file(file, JSON.stringify(report()));
        zip.file('images/aa.png', PNG);
        for (const [at, content] of Object.entries(extra)) zip.file(at, content);
        const res = await fetch(`${origin}/saved/comparisons?${new URLSearchParams({ name, project: 'Shop' })}`, {
            method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: await zip.generateAsync({ type: 'nodebuffer' }),
        });
        return { status: res.status, body: await res.json() };
    }

    test('keeps its arrangement and a copy of its reports, and no page', async () => {
        const { status, body: entry } = await send();
        assert.equal(status, 200);
        assert.equal(entry.kind, 'comparison');
        assert.deepEqual(entry.summary, { reports: 2, context: 'time' });
        assert.equal(entry.reports, undefined);
        const zip = await JSZip.loadAsync((await call(`/saved/entries/${entry.id}/download`)).body);
        assert.deepEqual(Object.values(zip.files).filter((f) => !f.dir && !KIT.test(f.name)).map((f) => f.name).sort(), ['comparison.json', 'images/aa.png', ...FILES]);
        for (const file of ['HOW-TO-READ.html', 'AGENTS.md', 'agent/SKILL.md', 'agent/comparison.md', 'agent/comparison.schema.json']) assert.ok(zip.file(file), file);
        const guide = await zip.file('HOW-TO-READ.html').async('string');
        assert.match(guide, /<title>How to read this comparison<\/title>/);
        assert.doesNotMatch(guide, /\{\{|to read in any browser/, 'a saved comparison has no page of its own to name');
        assert.equal(JSON.parse(await zip.file('comparison.json').async('string')).document.title, 'Release 3.2 against 3.1');
        assert.equal((await call(`/saved/entries/${entry.id}/files/${encodeURIComponent('reports')}/${encodeURIComponent('01 Old.a11y-report.json')}`)).body.scenarioName, 'Checkout');
        assert.deepEqual((await call('/saved/search?q=old+shop.example/cart')).body.ids, [entry.id]);
    });

    test('its download loads back as the comparison it was', async () => {
        const { body: entry } = await send(arrangement({ context: 'versions' }));
        const { readCompareZip } = await import('../js/comparison-bundle.js');
        const back = await readCompareZip(JSZip, (await call(`/saved/entries/${entry.id}/download`)).body);
        assert.deepEqual([back.kind, back.context, back.reports.map((r) => r.name)], ['comparison', 'versions', ['Old', 'New']]);
    });

    test('refused, leaves nothing behind', async () => {
        const climbing = arrangement({ reports: [{ file: 'reports/../../x.a11y-report.json' }, { file: FILES[1] }] });
        assert.equal((await send(climbing, { 'reports/../../x.a11y-report.json': '{}' })).status, 400);
        assert.equal((await send(arrangement({ reports: [{ file: FILES[0] }] }))).status, 400);
        assert.equal((await send(arrangement({ reports: [{ file: FILES[0] }, { file: 'reports/none.a11y-report.json' }] }))).status, 400);
        assert.equal((await send(arrangement(), { [FILES[1]]: '{"no":"scans"}' })).status, 400);
        assert.deepEqual(fs.readdirSync(dir), []);
    });

    test('takes a new arrangement of the same reports, not other reports', async () => {
        const { body: entry } = await send();
        const url = `/saved/entries/${entry.id}/comparison`;
        const turned = arrangement({ context: 'versions', order: 'given', reports: arrangement().reports.reverse() });
        const over = await call(url, { comparison: turned, name: 'Turned', content: 1 });
        assert.equal(over.status, 200);
        assert.deepEqual([over.body.name, over.body.content, over.body.summary.context], ['Turned', 2, 'versions']);
        const kept = (await call(`/saved/entries/${entry.id}/files/comparison.json`)).body;
        assert.deepEqual([kept.document.title, kept.reports[0].file], ['Turned', FILES[1]]);
        assert.equal((await call(url, { comparison: turned, name: 'Turned', content: 1 })).status, 409);
        const other = arrangement({ reports: [{ file: FILES[0] }, { file: 'reports/03.a11y-report.json' }] });
        assert.equal((await call(url, { comparison: other, name: 'Turned', content: 2 })).status, 400);
    });

    test('renamed, goes by its new name when opened', async () => {
        const { body: entry } = await send();
        await call(`/saved/entries/${entry.id}/details`, { name: 'Renamed', revision: 1 });
        assert.equal((await call(`/saved/entries/${entry.id}/files/comparison.json`)).body.document.title, 'Renamed');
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

    test('deleted while it is saved over, it is saved or gone, never an error of the server', async () => {
        for (let i = 0; i < 5; i += 1) {
            const { body: entry } = await call('/saved/workflows', { config: config(), name: 'W' });
            const [over, deleted] = await Promise.all([
                call(`/saved/entries/${entry.id}/workflow`, { config: config(), name: 'W', content: 1 }),
                call('/saved/delete', { ids: [entry.id] }),
            ]);
            assert.ok([200, 404].includes(over.status), `${over.status}`);
            assert.deepEqual(deleted.body.deleted, [entry.id]);
        }
        assert.deepEqual(fs.readdirSync(dir), []);
    });

    test('deleted twice at once, neither fails', async () => {
        const { body: entry } = await upload(report());
        const answers = await Promise.all([1, 2, 3].map(() => call('/saved/delete', { ids: [entry.id] })));
        assert.deepEqual(answers.flatMap((a) => a.body.failed), []);
        assert.deepEqual(answers.flatMap((a) => a.body.deleted), [entry.id]);
    });

    test('files outside what an entry offers are refused', async () => {
        const { body } = await upload(report());
        for (const at of ['saved.json', '..%2F..%2Fx.json', 'images/..%2Fsaved.json', 'nope.json']) {
            assert.equal((await call(`/saved/entries/${body.id}/files/${at}`)).status, 404, at);
        }
    });
});

describe('saving over an entry', () => {
    const stored = (id, file) => JSON.parse(fs.readFileSync(path.join(dir, id, file), 'utf8'));

    test('a workflow takes the new one, without its hidden values', async () => {
        const { body } = await call('/saved/workflows', { config: config(), name: 'Checkout' });
        const changed = config({ url: 'https://next.example/' });
        const { status, body: next } = await call(`/saved/entries/${body.id}/workflow`, { config: changed, name: 'Checkout 2', content: 1 });
        assert.equal(status, 200);
        assert.deepEqual([next.name, next.summary.url, next.content, next.revision], ['Checkout 2', 'https://next.example/', 2, 2]);
        assert.equal(stored(body.id, next.configFile).url, 'https://next.example/');
        assert.doesNotMatch(JSON.stringify(stored(body.id, next.configFile)), /hunter2/);
    });

    test('a report takes its review and name, its scans left as they were', async () => {
        const { body } = await upload(report());
        assert.equal(body.summary.reviewed, false);
        const review = { product: {}, criteria: { '1.1.1': { conformance: 'supports', remarks: 'Checked' } }, clauses: {} };
        const { body: next } = await call(`/saved/entries/${body.id}/review`, { review, scans: [], name: 'Reviewed', project: 'Shop', content: 1 });
        assert.equal(next.summary.reviewed, true);
        const kept = stored(body.id, body.file);
        assert.deepEqual(kept.conformanceReview, review);
        assert.equal(kept.reportName, 'Reviewed');
        assert.deepEqual(kept.scans, report().scans);
    });

    test('is refused when it was saved from elsewhere, not when only its details changed', async () => {
        const { body } = await upload(report());
        const at = `/saved/entries/${body.id}`;
        await call(`${at}/details`, { name: 'Renamed', revision: 1 });
        assert.equal((await call(`${at}/review`, { review: null, name: 'A', content: 1 })).status, 200);
        assert.equal((await call(`${at}/review`, { review: null, name: 'B', content: 1 })).status, 409);
        assert.equal((await call(`${at}/workflow`, { config: config(), name: 'C', content: 2 })).status, 400);
    });

    test('two at once: one is saved, the other refused', async () => {
        const { body } = await upload(report());
        const save = (name) => call(`/saved/entries/${body.id}/review`, { review: null, name, content: 1 });
        assert.deepEqual((await Promise.all([save('A'), save('B')])).map((r) => r.status).sort(), [200, 409]);
    });

    test('a renamed report goes by its new name when opened', async () => {
        const { body } = await upload(report());
        await call(`/saved/entries/${body.id}/details`, { name: 'March audit', revision: 1 });
        assert.equal(stored(body.id, body.file).reportName, 'March audit');
    });
});

describe('running again', () => {
    const values = async (id) => {
        const { body } = await call(`/saved/entries/${id}/masked-fields`);
        return Object.fromEntries(body.fields.map((f) => [f.key, 'typed']));
    };

    test('asks for the hidden values, then queues a new batch that says where it came from', async () => {
        const { body } = await upload(report({ config: config() }));
        assert.equal((await call(`/saved/entries/${body.id}/rerun`, {})).status, 400);
        assert.equal(queued, null);
        const typed = await values(body.id);
        assert.equal(Object.keys(typed).length, 1);
        const { body: done } = await call(`/saved/entries/${body.id}/rerun`, { values: typed });
        assert.deepEqual(done, { sessionId: 'new', runs: 1, withoutWorkflow: 0 });
        assert.deepEqual(queued.origin, { id: body.id, name: 'Checkout 3.2', project: 'Shop' });
        assert.equal(queued.items[0].run.actions[0].value, 'typed');
        assert.equal(queued.items[0].run.url, 'https://shop.example/');
        assert.doesNotMatch(JSON.stringify([queued.config, queued.items[0].config]), /typed/);
    });

    test('a batch runs every row it kept, the one that failed too', async () => {
        writeBatch();
        const { body } = await call('/saved/from-queue', { sessionId: SESSION, name: 'All' });
        const typed = await values(body.id);
        assert.equal(Object.keys(typed).length, 1, 'one value the rows share is typed once');
        await call(`/saved/entries/${body.id}/rerun`, { values: typed });
        assert.deepEqual(queued.items.map((i) => [i.run.scenarioName, i.run.url, i.row]), [['Shoes', 'https://shop.example/shoes', 1], ['Bags', 'https://shop.example/bags', 2]]);
    });

    test('a workflow runs its batch section, or once when that is off', async () => {
        const batch = { enabled: true, namePattern: 'Product {var:p}', rows: [{ url: 'https://shop.example/a', vars: { p: 'A' } }, { vars: { p: 'B' } }] };
        const { body: on } = await call('/saved/workflows', { config: config({ batch }), name: 'On' });
        await call(`/saved/entries/${on.id}/rerun`, { values: await values(on.id) });
        assert.deepEqual(queued.items.map((i) => [i.run.scenarioName, i.run.url, i.run.vars]), [['Product A', 'https://shop.example/a', { p: 'A' }], ['Product B', 'https://shop.example/', { p: 'B' }]]);
        const { body: off } = await call('/saved/workflows', { config: config({ batch: { ...batch, enabled: false } }), name: 'Off' });
        await call(`/saved/entries/${off.id}/rerun`, { values: await values(off.id) });
        assert.equal(queued.items.length, 1);
    });

    test('a run saved from a batch keeps its row\'s variables', async () => {
        const folder = writeBatch();
        const manifest = files.readManifest(folder);
        manifest.items[0].vars = { product: 'Shoes' };
        manifest.origin = { id: 'an-earlier-one', name: 'x', project: 'y' };
        files.writeManifest(folder, manifest);
        const { body } = await call('/saved/from-queue', { sessionId: SESSION, itemId: 'a', name: 'Shoes' });
        assert.equal(body.origin, 'an-earlier-one');
        await call(`/saved/entries/${body.id}/rerun`, { values: await values(body.id) });
        assert.deepEqual(queued.items[0].run.vars, { product: 'Shoes' });
    });

    test('a report that kept no configuration says so', async () => {
        const { body } = await upload(report());
        const { status, body: said } = await call(`/saved/entries/${body.id}/rerun`, {});
        assert.equal(status, 400);
        assert.match(said.error, /kept no workflow/);
    });
});

describe('downloading', () => {
    const namesIn = async (buffer) => Object.values((await JSZip.loadAsync(buffer)).files).filter((f) => !f.dir && !KIT.test(f.name)).map((f) => f.name).sort();
    const guideIn = async (buffer) => (await JSZip.loadAsync(buffer)).file('HOW-TO-READ.html')?.async('string');

    test('one entry is a package, without what the library keeps of it', async () => {
        const { body } = await upload(report({ config: config() }));
        const { body: zip, headers } = await call(`/saved/entries/${body.id}/download`);
        assert.match(headers.get('content-disposition'), /Checkout-3\.2\.zip/);
        assert.deepEqual(await namesIn(zip), ['Checkout-3.2.a11y-config.json', 'Checkout-3.2.a11y-report.json', 'images/aa.png']);
        const guide = await guideIn(zip);
        assert.match(guide, /<td><code>Checkout-3\.2\.a11y-report\.json<\/code><\/td>/);
        assert.match(guide, /<td><code>Checkout-3\.2\.a11y-config\.json<\/code><\/td>/);
        assert.doesNotMatch(guide, /\{\{/);
    });

    test('one run of a batch is its own package', async () => {
        writeBatch();
        const { body } = await call('/saved/from-queue', { sessionId: SESSION, name: 'All' });
        const { body: zip } = await call(`/saved/entries/${body.id}/download?run=a`);
        assert.deepEqual(await namesIn(zip), ['Shoes.a11y-config.json', 'Shoes.json', 'images/aa.png']);
        assert.match(await guideIn(zip), /<td><code>Shoes\.json<\/code><\/td>/);
        const whole = await guideIn((await call(`/saved/entries/${body.id}/download`)).body);
        assert.match(whole, /<title>How to read this batch<\/title>/);
        assert.match(whole, /<td>Shoes<\/td>/);
    });

    test('many at once hold no listener for each', async () => {
        const ids = [];
        for (let i = 0; i < 15; i += 1) ids.push((await upload(report())).body.id);
        const warned = [];
        const onWarning = (w) => warned.push(w.name);
        process.on('warning', onWarning);
        const { status } = await call('/saved/download.zip', { ids });
        await new Promise((resolve) => setImmediate(resolve));
        process.off('warning', onWarning);
        assert.equal(status, 200);
        assert.deepEqual(warned, []);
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
        assert.ok(await guideIn(inner), 'each one carries how to read it');
    });
});
