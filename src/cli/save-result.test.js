'use strict';

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { configFromSpec, saveRunResult, saveBatchResult } = require('./save-result');
const { parseCliArgs } = require('./run-spec');
const { createSavedLibrary } = require('../server-side/saved-library');

let root;
let dir;
let library;
let clock;

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'save-result-'));
    dir = path.join(root, 'saved');
    clock = Date.parse('2026-01-01T10:00:00Z');
    library = createSavedLibrary({ dir, now: () => { clock += 60000; return clock; } });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const SPEC = {
    url: 'https://shop.example/',
    scenarioName: 'Checkout',
    actions: [
        { type: 'repeat', actions: [{ type: 'setPassword', selector: '#p', value: 'hunter2' }] },
        { type: 'setPassword', selector: '#q', value: { $env: 'SHOP_PASSWORD' } },
        { type: 'a11yScan' },
    ],
    customSteps: [{ id: 'login', steps: [{ type: 'setPassword', selector: '#p', value: 'hunter3' }] }],
    viewport: { width: 1234, height: 567 },
};

function writeRun(outDir, spec = SPEC) {
    fs.mkdirSync(path.join(outDir, 'images'), { recursive: true });
    fs.writeFileSync(path.join(outDir, 'images', 'aa.png'), 'png');
    fs.writeFileSync(path.join(outDir, 'payload.json'), JSON.stringify({
        url: spec.url, scenarioName: spec.scenarioName, timestamp: '2026-01-01T09:00:00.000Z', actions: spec.actions,
        scans: [{ url: spec.url, summary: { failCount: 2, reviewCount: 1, passesCount: 5 }, screenshots: [{ dataUrl: 'images/aa.png' }] }],
    }));
    return outDir;
}

const runDir = (stamp, store = 'store') => path.join(root, store, 'Checkout', 'runs', stamp);
const options = { specPath: '/none/spec.json' };
const everything = (at = dir) => fs.readdirSync(at, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile()).map((f) => fs.readFileSync(path.join(f.parentPath, f.name), 'utf8')).join('\n');

test('a run is a report with its pictures and its workflow', async () => {
    const entry = await saveRunResult(writeRun(runDir('1')), SPEC, { ...options, saveProject: 'Shop' }, library);
    assert.equal(entry.kind, 'report');
    assert.equal(entry.name, 'Checkout');
    assert.equal(entry.project, 'Shop');
    assert.equal(entry.ranAt, '2026-01-01T09:00:00.000Z');
    assert.equal(entry.summary.findings.fail, 2);
    assert.deepEqual(fs.readdirSync(path.join(dir, entry.id)).sort(), ['Checkout.a11y-config.json', 'Checkout.a11y-report.json', 'images', 'saved.json']);
    assert.deepEqual(fs.readdirSync(path.join(dir, entry.id, 'images')), ['aa.png']);
});

test('a password written in the spec is not saved, and is asked for to run it again', async () => {
    const entry = await saveRunResult(writeRun(runDir('1')), SPEC, options, library);
    assert.doesNotMatch(everything(), /hunter/);
    assert.match(everything(), /SHOP_PASSWORD/);
    const { fields } = await library.hiddenValuesOf(entry.id);
    assert.ok(fields.length);
    const typed = Object.fromEntries(fields.map((f) => [f.key, 'typed']));
    const { items } = await library.queueItemsOf(entry.id, typed);
    assert.deepEqual(items[0].run.viewport, SPEC.viewport);
    assert.equal(items[0].run.actions[0].actions[0].value, 'typed');
    assert.deepEqual(items[0].run.actions[1].value, { $env: 'SHOP_PASSWORD' });
});

test('starting variables run again with it', async () => {
    const spec = { url: 'https://shop.example/', scenarioName: 'Checkout', actions: [{ type: 'a11yScan', label: '{var:who}' }], vars: { who: 'Ann' } };
    const entry = await saveRunResult(writeRun(runDir('1'), spec), spec, options, library);
    const { items } = await library.queueItemsOf(entry.id);
    assert.deepEqual(items.map((i) => i.run.vars), [{ who: 'Ann' }]);
});

test('runs of a scenario in one store share an origin, others do not', async () => {
    const save = (at) => saveRunResult(writeRun(at), SPEC, options, library);
    const first = await save(runDir('1'));
    const second = await save(runDir('2'));
    const third = await save(runDir('3'));
    const elsewhere = await save(runDir('1', 'other'));
    assert.equal(first.origin, null);
    assert.equal(second.origin, first.id);
    assert.equal(third.origin, first.id);
    assert.equal(elsewhere.origin, null);
    const { previousFinder } = await import('../js/saved-previous.js');
    const { entries } = await library.list();
    const at = (entry, minute) => ({ ...entries.find((e) => e.id === entry.id), ranAt: `2026-01-01T09:0${minute}:00.000Z` });
    const dated = [at(first, 1), at(second, 2), at(third, 3), at(elsewhere, 4)];
    const find = previousFinder(dated);
    assert.deepEqual(dated.map((e) => find(e)?.id), [undefined, first.id, second.id, undefined]);
    const afterFirst = previousFinder(dated.slice(1));
    assert.equal(afterFirst(dated[2])?.id, second.id, 'the first one deleted');
});

test('a spec read from the library is the origin of its results', async () => {
    const workflow = await library.saveWorkflow({ ...configFromSpec(SPEC), url: SPEC.url }, { name: 'Checkout' });
    const specPath = path.join(dir, workflow.id, workflow.file);
    const entry = await saveRunResult(writeRun(runDir('1')), SPEC, { specPath }, library);
    assert.equal(entry.origin, workflow.id);
});

test('a batch is one entry, its results together, each with its variables', async () => {
    const batchDir = path.join(root, 'store', 'Products', 'batches', '1');
    const runs = ['Shoes', 'Bags', 'Hats'].map((name) => ({
        spec: { ...SPEC, scenarioName: name, url: `https://shop.example/${name}`, vars: { product: name } },
    }));
    writeRun(path.join(batchDir, '1-Shoes'), runs[0].spec);
    writeRun(path.join(batchDir, '2-Bags'), runs[1].spec);
    const manifest = {
        type: 'a11y-queue-session', version: 1, source: 'cli', name: 'Products', startedAt: '2026-01-01T09:00:00.000Z',
        items: runs.map(({ spec }, i) => ({
            id: i + 1, name: spec.scenarioName, url: spec.url, status: i < 2 ? 'done' : 'error', scans: 1,
            file: i < 2 ? `${i + 1}-${spec.scenarioName}/payload.json` : null, findings: i < 2 ? { fail: 2, cantTell: 1, pass: 5 } : undefined,
        })),
    };
    const entry = await saveBatchResult(batchDir, manifest, runs, options, library);
    assert.equal(entry.kind, 'batch');
    assert.equal(entry.summary.runs, 2);
    assert.equal(entry.summary.withoutResult, 1);
    assert.equal(entry.summary.findings.fail, 4);
    assert.deepEqual((await library.runsOf(entry.id)).map((r) => r.file), ['1-Shoes.a11y-report.json', '2-Bags.a11y-report.json', null]);
    assert.deepEqual(fs.readdirSync(path.join(dir, entry.id, 'images')), ['aa.png']);
    assert.doesNotMatch(everything(), /hunter/);
    const { fields } = await library.hiddenValuesOf(entry.id);
    const { items } = await library.queueItemsOf(entry.id, Object.fromEntries(fields.map((f) => [f.key, 'x'])));
    assert.deepEqual(items.map((i) => [i.run.url, i.run.vars.product]), runs.map(({ spec }) => [spec.url, spec.vars.product]));
});

test('--save is off unless given, and a project turns it on', () => {
    assert.equal(parseCliArgs(['a.json']).options.save, false);
    assert.equal(parseCliArgs(['a.json', '--save']).options.save, true);
    const { options: given, errors } = parseCliArgs(['a.json', '--save-project', ' Shop ']);
    assert.deepEqual([given.save, given.saveProject, errors], [true, 'Shop', []]);
    assert.match(parseCliArgs(['a.json', '--save-project', 'x'.repeat(101)]).errors.join(), /100 characters/);
    assert.match(parseCliArgs(['a.json', '--save', '--dry-run']).errors.join(), /does not take --save/);
});
