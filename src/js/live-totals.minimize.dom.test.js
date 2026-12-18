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

function memoryStorage(kept = {}) {
    return {
        getItem: (k) => (k in kept ? kept[k] : null),
        setItem: (k, v) => { kept[k] = String(v); },
        kept,
    };
}

const SCAN = {counts: {violations: 3, incomplete: 2, passes: 10}, domNodes: 1200};
const $ = (sel) => document.querySelector(sel);

beforeEach(() => {
    document.body.innerHTML = '';
    document.documentElement.className = '';
});

describe('minimizing the floating scan totals', () => {
    test('Minimize collapses the card to a button that opens it again, focus going with it', () => {
        const storage = memoryStorage({'a11y-lab-live-totals-minimized': 'false'});
        const totals = createLiveTotals({storage});
        totals.add(SCAN);
        const panel = $('.live-totals-panel');
        const minimize = $('.live-totals-minimize');
        const restore = $('.live-totals-restore');
        assert.equal(panel.hidden, false);
        assert.equal(restore.hidden, true);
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
        const totals = createLiveTotals({storage: memoryStorage()});
        totals.add(SCAN);
        totals.add(SCAN);
        const restore = $('.live-totals-restore');
        assert.equal($('.live-totals-restore-count').textContent, '2');
        assert.equal(restore.getAttribute('aria-label'), 'Show scan totals: 2 scans, 6 failing');
        assert.equal(restore.querySelectorAll('svg rect').length, 3);
    });

    test('the choice is kept for the next run', () => {
        const storage = memoryStorage({'a11y-lab-live-totals-minimized': 'false'});
        let totals = createLiveTotals({storage});
        totals.add(SCAN);
        $('.live-totals-minimize').click();
        assert.equal(storage.kept['a11y-lab-live-totals-minimized'], 'true');
        totals.reset();

        totals = createLiveTotals({storage});
        totals.add(SCAN);
        assert.equal($('.live-totals-panel').hidden, true);
        assert.equal($('.live-totals-restore').hidden, false);
    });

    test('with no choice yet it starts collapsed; left open, it starts open', () => {
        createLiveTotals({storage: memoryStorage()}).add(SCAN);
        assert.equal($('.live-totals-panel').hidden, true);
        assert.equal($('.live-totals-restore').hidden, false);

        document.body.innerHTML = '';
        createLiveTotals({storage: memoryStorage({'a11y-lab-live-totals-minimized': 'false'})}).add(SCAN);
        assert.equal($('.live-totals-panel').hidden, false);
    });

    test('inline, as in the watch dialog, it neither minimizes nor collapses', () => {
        createLiveTotals({inline: true, storage: memoryStorage({'a11y-lab-live-totals-minimized': 'true'})}).add(SCAN);
        assert.equal($('.live-totals-minimize'), null);
        assert.equal($('.live-totals-restore'), null);
        assert.equal($('.live-totals-panel').hidden, false);
    });
});
