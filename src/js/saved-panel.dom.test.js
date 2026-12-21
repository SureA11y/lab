'use strict';

// DOM tests for the saved section (createSavedPanel) and its details dialog,
// under jsdom, on the page's own markup.

const {test, describe, before, beforeEach} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');

let mod;
let dialogs;
let pane;

before(async () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    pane = new JSDOM(html).window.document.getElementById('pane-saved').outerHTML;
    const {window: win} = new JSDOM('<!doctype html><html><body></body></html>', {pretendToBeVisual: true});
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.Node = win.Node;
    globalThis.HTMLElement = win.HTMLElement;
    globalThis.CSS = win.CSS?.escape ? win.CSS : {escape: (s) => String(s).replace(/["\\]/g, '\\$&')};
    mod = await import('./saved-panel.js');
    dialogs = await import('./saved-details-dialog.js');
});

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const settle = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
const names = () => $$('.saved-row .saved-name').map((n) => n.textContent);
const status = () => $('#saved-status').textContent;
const act = (name, id) => $(`[data-saved-action="${name}"][data-id="${id}"]`);
const bulk = (name) => $(`[data-bulk="${name}"]`);

function select(...ids) {
    for (const id of ids) {
        const box = $(`[data-select="${id}"]`);
        box.checked = !box.checked;
        box.dispatchEvent(new window.Event('change', {bubbles: true}));
    }
}

function choose(id, value) {
    $(id).value = value;
    $(id).dispatchEvent(new window.Event('change', {bubbles: true}));
}

const report = (id, over = {}) => ({
    id, kind: 'report', name: `Report ${id}`, project: 'Shop', note: '', revision: 1, file: 'r.a11y-report.json',
    ranAt: '2026-03-01T10:00:00Z', savedAt: '2026-03-02T10:00:00Z', bytes: 2048,
    summary: {scans: 2, pages: 1, findings: {fail: 3, cantTell: 4, pass: 5}}, ...over,
});
const batch = (id, over = {}) => report(id, {
    kind: 'batch', name: `Batch ${id}`, file: null, savedAt: '2026-03-03T10:00:00Z',
    summary: {runs: 2, withoutResult: 1, scans: 4, findings: {fail: 9, cantTell: 0, pass: 1}}, ...over,
});
const workflow = (id, over = {}) => report(id, {
    kind: 'workflow', name: `Workflow ${id}`, project: '', file: null, configFile: 'w.a11y-config.json', ranAt: null,
    savedAt: '2026-03-04T10:00:00Z', summary: {steps: 14, url: 'https://shop.example/'}, ...over,
});

const comparison = (id, over = {}) => report(id, {
    kind: 'comparison', name: `Comparison ${id}`, file: 'comparison.json', ranAt: null, savedAt: '2026-03-05T10:00:00Z',
    summary: {reports: 2, context: 'versions'}, ...over,
});

/** A library in memory, answering the calls the panel makes. */
function library(entries, {runs = [], searched = [], answers = {}} = {}) {
    const calls = [];
    const lib = {entries, calls};
    lib.fetchImpl = async (url, options = {}) => {
        const body = options.body ? JSON.parse(options.body) : undefined;
        calls.push({url, body});
        const custom = answers[url]?.(body, lib);
        const answer = (data, code = 200) => ({ok: code < 400, status: code, json: async () => data});
        if (custom) return answer(custom.data, custom.code);
        if (url === '/saved') return answer({dir: '/home/me/surea11y-saved', bytes: 0, entries: structuredClone(lib.entries)});
        if (url.startsWith('/saved/search')) return answer({ids: searched});
        if (url.endsWith('/runs')) return answer({runs});
        if (url === '/saved/delete') {
            lib.entries = lib.entries.filter((e) => !body.ids.includes(e.id));
            return answer({deleted: body.ids, failed: []});
        }
        if (url === '/saved/project') {
            for (const e of lib.entries) if (body.ids.includes(e.id)) e.project = body.project;
            return answer({changed: body.ids});
        }
        throw new Error(`unexpected call: ${url}`);
    };
    return lib;
}

async function open(lib, opts = {}) {
    const panel = mod.createSavedPanel({root: $('#pane-saved'), fetchImpl: lib.fetchImpl, searchDelayMs: 0, ...opts});
    await panel.refresh();
    return panel;
}

beforeEach(() => {
    document.body.innerHTML = pane;
    $('#pane-saved').hidden = false;
});

describe('the list', () => {
    test('with nothing saved, it says how to save and shows no filters', async () => {
        await open(library([]));
        assert.match($('#saved-list').textContent, /Nothing saved yet/);
        assert.equal($('#saved-filters').hidden, true);
        assert.equal($('#saved-count').hidden, true);
        assert.match($('#saved-folder').textContent, /\/home\/me\/surea11y-saved/);
    });

    test('each entry says what it is in words, newest saved first', async () => {
        await open(library([report('r'), batch('b'), workflow('w')]));
        assert.deepEqual(names(), ['Workflow w', 'Batch b', 'Report r']);
        assert.deepEqual($$('.saved-kind').map((k) => k.textContent), ['Workflow', 'Batch · 2 runs', 'Report']);
        assert.match($('[data-entry="b"] th').textContent, /1 more run ended with no result/);
        assert.match($('[data-entry="w"] th').textContent, /14 steps · https:\/\/shop\.example\//);
        assert.match($('[data-entry="w"] .saved-when').textContent, /Saved$/);
        assert.equal($('#saved-count').textContent, '3 entries · 6 KB');
    });

    test('every control of a row is named after its entry', async () => {
        await open(library([report('r')]));
        const row = $('[data-entry="r"]');
        assert.equal(row.querySelector('[data-select]').labels[0].textContent, 'Select Report r');
        for (const control of row.querySelectorAll('.queue-actions :is(a, button)')) {
            assert.match(control.getAttribute('aria-label') || control.textContent, /Report r/);
        }
    });

    test('names, projects and notes are text, never markup', async () => {
        await open(library([report('r', {name: '<img src=x>', project: '<b>p</b>', note: '<i>n</i>'})]));
        assert.equal($('#saved-list img, #saved-list b, #saved-list i'), null);
        assert.deepEqual(names(), ['<img src=x>']);
    });

    test('reading it again leaves the rows as they are unless something changed', async () => {
        const lib = library([report('r')]);
        const panel = await open(lib);
        const row = $('[data-entry="r"]');
        await panel.refresh();
        assert.equal($('[data-entry="r"]'), row);
        lib.entries.push(batch('b'));
        await panel.refresh();
        assert.deepEqual(names(), ['Batch b', 'Report r']);
    });

    test('a list that cannot be read says why, and recovers', async () => {
        let down = true;
        const lib = library([report('r')], {answers: {'/saved': () => (down ? {data: {error: 'disk away'}, code: 500} : null)}});
        const panel = await open(lib);
        assert.match(status(), /Could not read what is saved: disk away/);
        down = false;
        await panel.refresh();
        assert.equal(status(), '');
        assert.deepEqual(names(), ['Report r']);
    });
});

describe('finding', () => {
    const now = Date.parse('2026-03-10T00:00:00Z');

    test('filters by kind, project and date, and sorts', () => {
        const all = [report('a', {ranAt: '2026-03-09T00:00:00Z'}), batch('b', {project: 'none'}), workflow('w', {bytes: 9999})];
        const ids = (opts) => mod.shownEntries(all, {now, ...opts}).map((e) => e.id);
        assert.deepEqual(ids({kind: 'batch'}), ['b']);
        assert.deepEqual(ids({project: 'is:Shop'}), ['a']);
        assert.deepEqual(ids({project: 'none'}), ['w'], 'a project called none is not "No project"');
        assert.deepEqual(ids({project: 'is:none'}), ['b']);
        assert.deepEqual(ids({days: 7}), ['w', 'a']);
        assert.deepEqual(ids({sort: 'failures'}), ['b', 'a', 'w']);
        assert.deepEqual(ids({sort: 'size'})[0], 'w');
    });

    test('a search shows what the server found, says how many, and can be cleared', async () => {
        await open(library([report('r'), batch('b')], {searched: ['r']}));
        $('#saved-search').value = 'checkout';
        $('#saved-search').dispatchEvent(new window.Event('input'));
        await settle(15);
        assert.deepEqual(names(), ['Report r']);
        assert.equal(status(), '1 entry matches.');
        choose('#saved-kind', 'workflow');
        assert.match($('#saved-list').textContent, /Nothing matches/);
        $('[data-saved-action="clear-filters"]').click();
        assert.equal(names().length, 2);
        assert.equal(document.activeElement.id, 'saved-search');
    });

    test('what a filter hides is no longer selected', async () => {
        await open(library([report('r'), batch('b')]));
        select('r', 'b');
        choose('#saved-kind', 'batch');
        assert.match($('#saved-count').textContent, /^1 selected/);
        choose('#saved-kind', '');
        assert.equal($('[data-select="r"]').checked, false);
    });
});

describe('a batch', () => {
    const runs = [
        {id: 'one', name: 'Shoes', url: 'https://shop.example/shoes', status: 'done', file: 'Shoes.json', scans: 1, findings: {fail: 1, cantTell: 0}},
        {id: 'two', name: 'Bags', status: 'error', error: 'Site down', file: null},
    ];

    test('opens into its runs, each with its own actions, and closes', async () => {
        const seen = [];
        await open(library([batch('b')], {runs}), {
            onOpenRun: async (entry, run) => seen.push(['open', entry.id, run.id]),
            onSaveRun: async (entry, run) => seen.push(['save', entry.id, run.id]),
        });
        act('runs', 'b').click();
        await settle();
        assert.equal(act('runs', 'b').getAttribute('aria-expanded'), 'true');
        assert.equal($$('.saved-run').length, 2);
        assert.match($$('.saved-run')[1].textContent, /Failed: Site down.*No result/);
        act('open-run', 'b').click();
        act('save-run', 'b').click();
        await settle();
        assert.deepEqual(seen, [['open', 'b', 'one'], ['save', 'b', 'one']]);
        act('runs', 'b').click();
        assert.equal($$('.saved-run').length, 0);
        assert.equal(document.activeElement.getAttribute('data-focus-key'), 'runs:b');
    });

    test('of many runs shows a hundred at a time, focus going to the first new one', async () => {
        const many = Array.from({length: 150}, (_, i) => ({...runs[0], id: `r${i}`, name: `Run ${i}`}));
        await open(library([batch('b')], {runs: many}));
        act('runs', 'b').click();
        await settle();
        act('more-runs', 'b').click();
        assert.equal($$('.saved-run').length, 150);
        assert.equal(document.activeElement.getAttribute('data-focus-key'), 'open-run:b:r100');
    });
});

describe('a selection', () => {
    test('selects all shown, says how many, and clears back to the checkbox', async () => {
        await open(library([report('r'), batch('b')]));
        assert.equal(bulk('delete').parentElement.hidden, true);
        select('r');
        assert.equal($('[data-select-all]').indeterminate, true);
        $('[data-select-all]').checked = true;
        $('[data-select-all]').dispatchEvent(new window.Event('change', {bubbles: true}));
        assert.equal($$('.is-selected').length, 2);
        assert.equal(bulk('delete').parentElement.hidden, false);
        bulk('clear').click();
        assert.equal($$('.is-selected').length, 0);
        assert.equal(document.activeElement.getAttribute('data-focus-key'), 'select-all');
    });

    test('goes to Compare unless it holds no report, too many, or Compare is busy', async () => {
        const sent = [];
        const panel = await open(library([report('r'), batch('b'), workflow('w')]), {maxCompare: 2, onCompare: async (list) => sent.push(list.map((e) => e.id))});
        select('w');
        assert.equal(bulk('compare').getAttribute('aria-disabled'), 'true');
        bulk('compare').click();
        assert.match(status(), /Only reports and batches/);
        select('w', 'r', 'b');
        bulk('compare').click();
        assert.match(status(), /holds 3 reports, and Compare takes 2/);
        select('b');
        panel.setCompareBlocked('Compare is loading.');
        bulk('compare').click();
        assert.equal(status(), 'Compare is loading.');
        assert.deepEqual(sent, []);
        panel.setCompareBlocked(null);
        bulk('compare').click();
        await settle();
        assert.deepEqual(sent, [['r']]);
    });

    test('is deleted once confirmed, focus going to the next row', async () => {
        const lib = library([workflow('w'), batch('b'), report('r')]);
        await open(lib);
        select('w', 'b');
        bulk('delete').click();
        await settle();
        assert.match($('dialog').textContent, /Delete 2 saved entries\?.*cannot be undone/s);
        $('.confirm-dialog__actions button').click();
        await settle(20);
        assert.deepEqual(names(), ['Report r']);
        assert.equal(status(), 'Deleted 2 entries.');
        assert.equal(document.activeElement.getAttribute('data-focus-key'), 'row:r');
    });

    test('takes one project', async () => {
        const lib = library([workflow('w'), report('r')]);
        await open(lib);
        select('w', 'r');
        bulk('project').click();
        await settle();
        const input = $('dialog input');
        assert.equal(input.value, '', 'they are in different ones');
        input.value = 'Site';
        $('dialog form').dispatchEvent(new window.Event('submit', {cancelable: true}));
        await settle(20);
        assert.equal(status(), 'Set the project of 2 entries to “Site”.');
        assert.deepEqual(lib.entries.map((e) => e.project), ['Site', 'Site']);
    });
});

describe('running again', () => {
    test('is offered for what kept its configuration, and says why when it did not', async () => {
        const ran = [];
        await open(library([report('r', {configFile: 'r.a11y-config.json', origin: 'w'}), report('old'), workflow('w')]), {onRerun: async (e) => { ran.push(e.id); }});
        assert.match($('[data-entry="r"] th').textContent, /run again from “Workflow w”/);
        act('rerun', 'r').click();
        $('[data-focus-key="rerun:old"]').click();
        assert.match(status(), /kept no configuration/);
        await settle();
        assert.deepEqual(ran, ['r']);
    });

    test('asks first; while a batch runs, only editing it is possible', async () => {
        const {askHowToRerun} = await import('./saved-rerun-dialog.js');
        const buttons = () => $$('dialog button');
        const now = askHowToRerun(document, {entry: batch('b')});
        assert.match($('dialog').textContent, /Run “Batch b” again\?.*Its 3 runs go to the queue/s);
        buttons()[0].click();
        assert.equal(await now, 'run');
        const held = askHowToRerun(document, {entry: report('r'), blocked: 'A batch is running.'});
        buttons()[0].click();
        assert.ok($('dialog'), 'it stays open');
        buttons()[1].click();
        assert.equal(await held, 'edit');
    });
});

test('every icon button says what it does on hover', async () => {
    await open(library([report('r'), batch('b'), workflow('w', {configFile: 'w.json'})]));
    const titles = (id) => $$(`tr[data-entry="${id}"] .queue-icon-button`).map((b) => b.title);
    assert.deepEqual(titles('r'), ['Open', 'Download', 'Send to Compare', 'Run again', 'Edit details', 'Delete']);
    assert.deepEqual(titles('b'), ['Download', 'Send to Compare', 'Run again', 'Edit details', 'Delete']);
    assert.deepEqual(titles('w'), ['Open', 'Download', 'Run', 'Edit details', 'Delete']);
});

test('a result with an earlier one of the same workflow offers to compare them', async () => {
    const compared = [];
    const runs = [{id: 'one', name: 'Shoes', file: 'Shoes.json'}, {id: 'two', name: 'Bags', file: null}];
    const early = '2026-02-01T10:00:00Z';
    await open(library([
        report('new', {origin: 'old'}), report('old', {ranAt: early}),
        batch('b2', {origin: 'b1'}), batch('b1', {ranAt: early}),
    ], {runs}), {onComparePrevious: async (entry, previous, run) => compared.push([entry.id, previous.id, run?.name])});
    assert.equal(act('compare-previous', 'old'), null);
    assert.equal(act('compare-previous', 'new').textContent, 'Compare with the previous result of Report new: Report old');
    act('compare-previous', 'new').click();
    assert.equal(act('compare-previous', 'b2'), null, 'a batch of several is compared run by run');
    act('runs', 'b2').click();
    await settle();
    assert.equal($$('[data-saved-action="compare-previous"][data-id="b2"]').length, 1, 'only the run both have');
    act('compare-previous', 'b2').click();
    await settle();
    assert.deepEqual(compared, [['new', 'old', undefined], ['b2', 'b1', 'Shoes']]);
});

test('a comparison opens, and is neither run again nor sent to Compare', async () => {
    const opened = [];
    await open(library([comparison('c'), report('r')]), {onOpen: async (e) => opened.push(e.id)});
    const row = $('tr[data-entry="c"]');
    assert.match(row.textContent, /Comparison/);
    assert.match(row.textContent, /2 reports · versions/);
    assert.deepEqual([...row.querySelectorAll('.queue-icon-button')].map((b) => b.title), ['Open', 'Download', 'Edit details', 'Delete']);
    act('open', 'c').click();
    await settle();
    assert.deepEqual(opened, ['c']);
    select('c');
    bulk('compare').click();
    assert.match(status(), /Only reports and batches can be compared/);
});

describe('From saved…', () => {
    const runs = [{id: 'one', name: 'Shoes', file: 'Shoes.json'}, {id: 'two', name: 'Bags', file: null}];
    const pick = async (lib, opts) => {
        const {pickSaved} = await import('./saved-picker.js');
        const picked = pickSaved(document, {title: 'Load', searchDelayMs: 0, request: async (url) => (await lib.fetchImpl(url)).json(), ...opts});
        await settle();
        return {picked, submit: () => $('dialog form').dispatchEvent(new window.Event('submit', {cancelable: true}))};
    };
    const tick = (key) => {
        const input = $(`dialog [data-pick="${key}"]`);
        input.checked = true;
        input.dispatchEvent(new window.Event('change', {bubbles: true}));
    };

    test('lists only what fits, and takes one', async () => {
        const {picked, submit} = await pick(library([report('r'), workflow('w', {configFile: 'w.json'})]), {fits: (e) => !!e.configFile});
        assert.deepEqual($$('dialog .saved-name').map((n) => n.textContent), ['Workflow w']);
        submit();
        assert.match($('dialog [role="status"]').textContent, /Select an entry first/);
        tick('w');
        submit();
        assert.deepEqual((await picked).map((p) => p.entry.id), ['w']);
    });

    test('takes several, runs of a batch among them, and drops what a search hides', async () => {
        const {picked, submit} = await pick(library([report('r'), batch('b'), report('z')], {runs, searched: ['r', 'b']}), {multiple: true, runs: true, whole: false});
        assert.equal($('dialog [data-pick="b"]'), null, 'the batch itself is not one to pick here');
        $('dialog [data-runs-of="b"]').click();
        await settle();
        assert.equal($('dialog [data-pick="b:two"]'), null, 'a run with no result');
        tick('z');
        tick('b:one');
        tick('r');
        $('dialog input[type="search"]').value = 'shop';
        $('dialog input[type="search"]').dispatchEvent(new window.Event('input'));
        await settle(15);
        submit();
        assert.deepEqual((await picked).map((p) => [p.entry.id, p.run?.id]), [['r', undefined], ['b', 'one']]);
    });

    test('says why the ones picked cannot go together, and stays open', async () => {
        const {picked, submit} = await pick(library([report('r'), comparison('c')]), {multiple: true, check: (p) => (p.length > 1 ? 'On its own.' : null)});
        tick('r');
        tick('c');
        submit();
        assert.equal($('dialog [role="status"]').textContent, 'On its own.');
        const box = $('dialog [data-pick="r"]');
        box.checked = false;
        box.dispatchEvent(new window.Event('change', {bubbles: true}));
        submit();
        assert.deepEqual((await picked).map((p) => p.entry.id), ['c']);
    });

    test('with nothing that fits says so, and gives nothing when dismissed', async () => {
        const {picked} = await pick(library([report('r')]), {fits: () => false, nothing: 'No saved entry has a workflow yet.'});
        assert.equal($('dialog [role="status"]').textContent, 'No saved entry has a workflow yet.');
        $('dialog .secondary-button').click();
        assert.equal(await picked, null);
    });
});

describe('details', () => {
    test('of what came from an entry ask whether to save over it', async () => {
        const submit = () => $('dialog form').dispatchEvent(new window.Event('submit', {cancelable: true}));
        const over = dialogs.askSavedDetails(document, {title: 'Save', over: 'Checkout', values: {name: 'Checkout'}});
        submit();
        assert.equal((await over).over, true);
        const fresh = dialogs.askSavedDetails(document, {title: 'Save', over: 'Checkout', values: {name: 'Checkout'}});
        $('dialog input[value="new"]').checked = true;
        submit();
        assert.equal((await fresh).over, false);
    });

    test('changed elsewhere meanwhile: the dialog stays with what was typed, and a second try saves', async () => {
        const url = '/saved/entries/r/details';
        const lib = library([report('r')], {answers: {[url]: (body, self) => {
            if (body.revision === 1) {
                self.entries[0].revision = 2;
                return {data: {error: 'It was changed meanwhile.'}, code: 409};
            }
            Object.assign(self.entries[0], body);
            return {data: self.entries[0]};
        }}});
        await open(lib);
        act('details', 'r').click();
        await settle();
        const submit = () => $('dialog form').dispatchEvent(new window.Event('submit', {cancelable: true}));
        $('dialog input').value = 'Checkout';
        submit();
        await settle(20);
        assert.match($('dialog [role="alert"]').textContent, /changed meanwhile/);
        assert.equal($('dialog input').value, 'Checkout');
        submit();
        await settle(20);
        assert.equal($('dialog'), null);
        assert.equal(status(), 'Changed “Checkout”.');
        assert.deepEqual(names(), ['Checkout']);
    });

    test('a name is required, and the projects already used are suggested', async () => {
        const asked = dialogs.askSavedDetails(document, {title: 'Save this report', projects: ['Shop', 'Site']});
        const [name, project] = $$('dialog input');
        assert.equal(document.activeElement, name);
        assert.deepEqual([...document.getElementById(project.getAttribute('list')).children].map((o) => o.value), ['Shop', 'Site']);
        $('dialog form').dispatchEvent(new window.Event('submit', {cancelable: true}));
        await settle();
        assert.equal(name.getAttribute('aria-invalid'), 'true');
        assert.equal($('dialog [role="alert"]').textContent, 'Give it a name.');
        $('dialog .secondary-button').click();
        assert.equal(await asked, null);
    });
});
