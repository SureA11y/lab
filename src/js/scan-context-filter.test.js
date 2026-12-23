'use strict';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');

let collectScanContexts, scanMatchesContexts;
before(async () => {
    globalThis.A11Y_SCAN_GROUP_MERGE = require('../shared/scan-group-merge.js');
    ({ collectScanContexts, scanMatchesContexts } = await import('./scan-context-filter.js'));
});

const merged = (...names) => ({ mergedScan: true, contexts: names.map((name) => ({ name, outcomes: {} })) });

test('the contexts offered are those of the merged scans that kept them, when there are two or more', () => {
    assert.deepEqual(collectScanContexts([merged('Desktop', 'Mobile'), { label: 'Plain' }, merged('Desktop', 'Menu open')]), ['Desktop', 'Mobile', 'Menu open']);
    assert.deepEqual(collectScanContexts([merged('Desktop')]), []);
    assert.deepEqual(collectScanContexts([{ mergedScan: true, contexts: [{ name: 'Light' }, { name: 'Dark' }] }]), []);
    assert.deepEqual(collectScanContexts(null), []);
});

test('a scan shows when it has one of the contexts picked', () => {
    const mobile = new Set(['Mobile']);
    assert.equal(scanMatchesContexts({ label: 'Plain' }, new Set()), true);
    assert.equal(scanMatchesContexts({ label: 'Plain' }, mobile), false);
    assert.equal(scanMatchesContexts(merged('Desktop', 'Mobile'), mobile), true);
    assert.equal(scanMatchesContexts(merged('Desktop'), mobile), false);
    assert.equal(scanMatchesContexts({ runContext: { name: 'Mobile' } }, mobile), true);
    assert.equal(scanMatchesContexts({ mergedGroup: { members: [] } }, mobile), false);
});
