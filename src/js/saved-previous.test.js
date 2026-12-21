'use strict';

const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');

let previousFinder;
let matchingRun;
before(async () => { ({ previousFinder, matchingRun } = await import('./saved-previous.js')); });

const day = (n) => `2026-03-${String(n).padStart(2, '0')}T10:00:00Z`;
const workflow = (id, rows = 0) => ({ id, kind: 'workflow', savedAt: day(1), workflow: 'Checkout', summary: { steps: 3, rows } });
const report = (id, on, origin = null, name = 'Checkout') => ({ id, kind: 'report', ranAt: day(on), origin, workflow: name, summary: { scans: 1 } });
const batch = (id, on, origin = null, runs = 1, name = 'Checkout') => ({ id, kind: 'batch', ranAt: day(on), origin, workflow: name, summary: { runs } });
const idOf = (result, entries) => previousFinder(entries)(result)?.id ?? null;

describe('the result before another', () => {
    test('is the one it was run again from', () => {
        const [a, b] = [report('a', 2), batch('b', 3, 'a')];
        assert.equal(idOf(b, [a, b]), 'a');
        assert.equal(idOf(a, [a, b]), null);
    });

    test('is the latest earlier one of the same workflow, not a later one', () => {
        const all = [workflow('w'), batch('a', 2, 'w'), report('b', 4, 'w', 'Checkout 3.1'), batch('c', 6, 'w', 1, 'Checkout 3.2'), batch('d', 8, 'w')];
        assert.equal(idOf(all[3], all), 'b');
        assert.equal(idOf(all[1], all), null);
    });

    test('is found through a chain, whichever result each was run from', () => {
        const all = [report('a', 2), report('b', 3, 'a'), report('c', 4, 'a'), report('d', 5, 'b')];
        assert.equal(idOf(all[3], all), 'c');
    });

    test('is never one of another workflow, a workflow or a comparison', () => {
        const all = [report('x', 1), workflow('w'), { id: 'c', kind: 'comparison', savedAt: day(2), summary: { reports: 2 } }, report('a', 5, 'w')];
        assert.equal(idOf(all[3], all), null);
    });

    test('of a run saved from a batch is the same row, not its neighbour', () => {
        const all = [workflow('w', 2), report('shoes1', 2, 'w', 'Shoes'), report('bags1', 3, 'w', 'Bags'), report('shoes2', 5, 'w', 'Shoes')];
        assert.equal(idOf(all[3], all), 'shoes1');
        assert.equal(idOf(all[2], all), null);
    });

    test('of a batch of several is a batch of several', () => {
        const all = [workflow('w', 3), batch('a', 2, 'w', 3), report('r', 3, 'w'), batch('b', 4, 'w', 3)];
        assert.equal(idOf(all[3], all), 'a');
    });

    test('with what they came from deleted, needs the same workflow name', () => {
        const all = [report('a', 2, 'gone', 'Shoes'), report('b', 3, 'gone', 'Bags'), report('c', 4, 'gone', 'Shoes')];
        assert.equal(idOf(all[2], all), 'a');
    });

    test('of a batch in the queue, which is no entry yet', () => {
        const all = [workflow('w'), report('a', 2, 'w')];
        assert.equal(idOf({ kind: 'batch', origin: 'w', ranAt: day(3), workflow: 'x', summary: { runs: 1 } }, all), 'a');
    });

    test('entries that name each other end the search', () => {
        const all = [report('a', 2, 'b'), report('b', 3, 'a')];
        assert.equal(idOf(all[1], all), 'a');
    });
});

test('in a long line of results, each run again from the last, a search reads the line about once', () => {
    let reads = 0;
    const all = Array.from({ length: 300 }, (_, i) => ({
        ...report(`r${i}`, 1),
        ranAt: new Date(Date.parse(day(1)) + i * 60000).toISOString(),
        get origin() { reads += 1; return i ? `r${i - 1}` : null; },
    }));
    const find = previousFinder(all);
    reads = 0;
    assert.equal(find(all[299]).id, 'r298');
    assert.ok(reads <= 2 * all.length, `${reads} reads`);
});

test('a run is matched by its name, then by an address only one has', () => {
    const runs = [{ name: 'Shoes', url: '/v1/shoes', file: 's' }, { name: 'Bags', url: '/v1/bags', file: 'b' }, { name: 'Hats', url: '/v1/hats', file: null }];
    assert.equal(matchingRun({ name: 'Shoes', url: '/v2/shoes' }, runs).file, 's');
    assert.equal(matchingRun({ name: 'Bags, new', url: '/v1/bags' }, runs).file, 'b');
    assert.equal(matchingRun({ name: 'Hats', url: '/v2/hats' }, runs), null);
});
