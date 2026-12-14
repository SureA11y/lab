'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { alignRuns, varyingSegments, partsOf } = require('./scan-alignment.js');

const run = (...pages) => ({ scans: pages.map((p) => (Array.isArray(p) ? { url: p[0], label: p[1] } : { url: p, label: '' })) });
const site = (v) => (path) => `https://docs.example.com/sdk/${v}/#/${path}`;

test('a version folder that differs between runs and is fixed within each is left out', () => {
    const a = site('1.0.0'), b = site('1.1.0');
    const r = alignRuns([run(a('home'), a('cart')), run(b('home'), b('cart'))]);
    assert.deepEqual(r.ignored, [{ position: 2, values: ['1.0.0', '1.1.0'] }]);
    assert.equal(r.stats.columns, 2);
    assert.deepEqual(r.placement, [[0, 1], [0, 1]]);
    assert.equal(r.fits, true);
});

test('a differing host is left out too, but not a folder a run varies itself', () => {
    const r = alignRuns([
        run('https://staging.example.com/a/x', 'https://staging.example.com/b/x'),
        run('https://www.example.com/a/x', 'https://www.example.com/b/x'),
    ]);
    assert.deepEqual(r.ignored.map((x) => x.position), [0]);
    assert.deepEqual(r.placement, [[0, 1], [0, 1]]);
});

test('a page one run adds goes after the page that run scanned before it, and leaves gaps elsewhere', () => {
    const a = site('1'), b = site('2');
    const r = alignRuns([run(a('home'), a('cart'), a('pay')), run(b('home'), b('new'), b('cart'), b('pay'))]);
    assert.deepEqual(r.columns.map((c) => c.path.split('#/')[1]), ['home', 'new', 'cart', 'pay']);
    assert.deepEqual(r.placement, [[0, 2, 3], [0, 1, 2, 3]]);
    assert.equal(r.stats.inEvery, 3);
    assert.deepEqual(r.stats.perRun.map((p) => [p.gaps, p.added]), [[1, 0], [0, 1]]);
});

test('one address scanned as two states is two pages, told apart by name', () => {
    const a = site('1'), b = site('2');
    const r = alignRuns([run([a(''), 'Home'], [a(''), 'Home - search']), run([b(''), 'Home - search'], [b(''), 'Home'])]);
    assert.deepEqual(r.placement, [[0, 1], [1, 0]]);
});

test('a page whose address changed is found by its unique name, and one renamed by its address', () => {
    const r = alignRuns([
        run(['https://x.test/a', 'Alpha'], ['https://x.test/b', 'Beta'], ['https://x.test/c', 'Gamma']),
        run(['https://x.test/a2', 'Alpha'], ['https://x.test/b', 'Beta, renamed'], ['https://x.test/c', 'Gamma']),
    ]);
    assert.deepEqual(r.placement, [[0, 1, 2], [0, 1, 2]]);
    assert.equal(r.stats.byName, 1);
    assert.equal(r.stats.byAddress, 1);
});

test('a name shared by several pages is not used to match', () => {
    const r = alignRuns([
        run(['https://x.test/a/o', 'Overview'], ['https://x.test/b/o', 'Overview']),
        run(['https://x.test/a/o2', 'Overview'], ['https://x.test/b/o', 'Overview']),
    ]);
    assert.equal(r.stats.columns, 3);
    assert.equal(r.stats.byName, 0);
});

test('runs that share few pages do not fit', () => {
    const r = alignRuns([run('https://x.test/a', 'https://x.test/b', 'https://x.test/c'), run('https://x.test/d', 'https://x.test/e', 'https://x.test/a')]);
    assert.equal(r.fits, false);
    assert.ok(r.stats.sharedShare < 0.5);
});

test('runs in a different order do not fit, and the share in order says how much', () => {
    const pages = ['a', 'b', 'c', 'd', 'e'].map((p) => `https://x.test/${p}`);
    const r = alignRuns([run(...pages), run(...pages.slice().reverse())]);
    assert.equal(r.stats.sharedShare, 1);
    assert.equal(r.stats.perRun[1].inOrder, 0.2);
    assert.equal(r.fits, false);
});

test('empty and odd input give empty results', () => {
    assert.deepEqual(alignRuns([]).placement, []);
    assert.equal(alignRuns(null).fits, false);
    const r = alignRuns([{ scans: [{}] }, { scans: [] }]);
    assert.equal(r.stats.columns, 1);
    assert.deepEqual(r.placement, [[0], []]);
    assert.deepEqual(varyingSegments([[partsOf('https://a.test/x')], [partsOf('https://b.test/x')]]), []);
});
