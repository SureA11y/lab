'use strict';
const {test, before} = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');

let runTiming;
before(async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.Node = dom.window.Node;
    globalThis.HTMLElement = dom.window.HTMLElement;
    ({runTiming} = await import('./chat-workflow.js'));
});

test('a run\'s time, its scans before and after merging, and its three longest steps', () => {
    const timing = runTiming({
        actionResults: [
            {index: 0, actionPath: '1', type: 'navigate', durationMs: 400},
            {index: 1, actionPath: '2', type: 'forEachElement', durationMs: 60000},
            {index: 2, actionPath: '3', type: 'group', durationMs: 9000},
            {index: 3, actionPath: '4', type: 'a11yScan', durationMs: 600},
            {index: 4, actionPath: '5', type: 'wait', status: 'skipped-disabled'},
        ],
        scans: [{mergedScan: true, contexts: [{}, {}]}, {}, {mergedScan: true, contexts: [{}, {}, {}]}],
    });
    assert.deepEqual(timing, {
        tookMs: 70000, scans: 3, scansRun: 6,
        longest: [{step: '2', type: 'forEachElement', ms: 60000}, {step: '3', type: 'group', ms: 9000}, {step: '4', type: 'a11yScan', ms: 600}],
    });
});

test('nothing to say without timed steps', () => {
    assert.equal(runTiming(null), null);
    assert.equal(runTiming({actionResults: [], scans: []}), null);
});
