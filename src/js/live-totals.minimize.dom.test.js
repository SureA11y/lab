'use strict';
const {test, describe, before, beforeEach} = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');

let createLiveTotals;
let win;
before(async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', {pretendToBeVisual: true});
    win = dom.window;
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.Node = win.Node;
    globalThis.HTMLElement = win.HTMLElement;
    ({createLiveTotals} = await import('./live-totals.js'));
});

const SCAN = {counts: {violations: 3, incomplete: 2, passes: 10}, domNodes: 1200};
const $ = (sel) => document.querySelector(sel);

beforeEach(() => {
    document.body.innerHTML = '';
    document.documentElement.className = '';
});

describe('minimizing the floating scan totals', () => {
    test('Minimize collapses the card to a button that opens it again, focus going with it', () => {
        const totals = createLiveTotals();
        totals.add(SCAN);
        const panel = $('.live-totals-panel');
        const minimize = $('.live-totals-minimize');
        const restore = $('.live-totals-restore');
        restore.click();
        assert.equal(panel.hidden, false);
        assert.equal(restore.hidden, true);
        assert.equal(document.activeElement, minimize);
        assert.equal(minimize.getAttribute('aria-controls'), panel.id);
        assert.equal(restore.getAttribute('aria-controls'), panel.id);

        minimize.click();
        assert.equal(panel.hidden, true);
        assert.equal(restore.hidden, false);
        assert.equal(document.activeElement, restore);
        assert.equal(restore.getAttribute('aria-expanded'), 'false');
        assert.ok($('#live-totals').classList.contains('is-minimized'));
        assert.ok(document.documentElement.classList.contains('has-floating-totals-minimized'));

        restore.click();
        assert.equal(panel.hidden, false);
        assert.equal(restore.hidden, true);
        assert.equal(document.activeElement, minimize);
        assert.ok(!document.documentElement.classList.contains('has-floating-totals-minimized'));
    });

    test('the button shows the scans and names them with the failures', () => {
        const totals = createLiveTotals();
        totals.add(SCAN);
        totals.add(SCAN);
        const restore = $('.live-totals-restore');
        assert.equal($('.live-totals-restore-count').textContent, '2');
        assert.equal(restore.getAttribute('aria-label'), 'Show scan totals: 2 scans, 6 failing');
        assert.equal(restore.querySelectorAll('svg rect').length, 3);
    });

    test('every run starts collapsed, even after the last one was left open', () => {
        let totals = createLiveTotals();
        totals.add(SCAN);
        assert.equal($('.live-totals-panel').hidden, true);
        assert.equal($('.live-totals-restore').hidden, false);
        $('.live-totals-restore').click();
        assert.equal($('.live-totals-panel').hidden, false);

        totals.reset();
        totals.add(SCAN);
        assert.equal($('.live-totals-panel').hidden, true, 'the same counter, for the next run');

        document.body.innerHTML = '';
        totals = createLiveTotals();
        totals.add(SCAN);
        assert.equal($('.live-totals-panel').hidden, true, 'a new page');
    });

    test('inline, as in the watch dialog, it neither minimizes nor collapses', () => {
        createLiveTotals({inline: true}).add(SCAN);
        assert.equal($('.live-totals-minimize'), null);
        assert.equal($('.live-totals-restore'), null);
        assert.equal($('.live-totals-panel').hidden, false);
    });

    test('a dry run shows the scans it would have taken, collapsed, without tallies', () => {
        const totals = createLiveTotals();
        totals.showDryRun({scans: 12, scansText: '12 scans not run (20 before merging)'});

        assert.equal($('.live-totals-panel').hidden, true);
        assert.equal($('.live-totals-restore-count').textContent, '12');
        assert.equal($('.live-totals-restore').getAttribute('aria-label'), 'Show scan totals: 12 scans not run (20 before merging)');
        assert.equal($('.live-totals-scans').textContent, '12 scans not run (20 before merging)');
        assert.equal($('.live-totals-row').hidden, true);
        assert.equal($('.live-totals-dom').hidden, true);
        assert.ok($('#live-totals').classList.contains('is-finished'));
        assert.equal($('.live-totals-dismiss').disabled, false);

        totals.reset();
        totals.add(SCAN);
        assert.equal($('.live-totals-row').hidden, false);
        assert.match($('.live-totals-scans').textContent, /^1 scan$/);
    });
});
