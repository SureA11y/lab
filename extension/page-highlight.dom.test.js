'use strict';

// The overlay page-highlight.js draws in the page, under jsdom: a finding's
// boxes numbered as its card lists them and named by no label, and one
// element shown on its own named, the others faded.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

let HL;
let win;

before(() => {
    const dom = new JSDOM('<!doctype html><html><body><img class="a0"><img class="a1"><img class="a2"></body></html>', { pretendToBeVisual: true, runScripts: 'outside-only' });
    win = dom.window;
    require('./page-highlight.js');
    HL = globalThis.A11Y_PAGE_HIGHLIGHT;
});

after(() => {
    // Stop the overlays' timers so the process can end.
    for (const id of [HL.OVERLAY_ID, HL.PINNED_ID]) {
        const host = win.document.getElementById(id);
        if (host && host.__surea11yStop) host.__surea11yStop();
    }
    win.close();
});

// Runs the call as execInTab would, in the jsdom page: the function made
// again there, so it sees the page's globals.
function inPage(call) {
    const src = '(' + call.func.toString() + ')';
    const f = win.eval(src);
    return f.apply(null, call.args);
}

describe('the page overlay', () => {
    const targets = HL.targetsOf([{ target: ['img.a0'] }, { target: [] }, { target: ['img.a2'] }]);
    const shadow = () => win.document.getElementById(HL.OVERLAY_ID).shadowRoot;

    test('numbers each target by its place in the list, those with no selector counted', () => {
        assert.deepEqual(targets.map((t) => [t.s, t.n, t.o]), [['img.a0', 1, 3], ['img.a2', 3, 3]]);
    });

    test('a finding\'s boxes carry their numbers and no label', () => {
        const result = inPage(HL.show(targets, { label: 'Images need alt text', tone: 'fail' }));
        assert.equal(result.found, 2);
        const boxes = Array.from(shadow().querySelectorAll('.box'));
        assert.deepEqual(boxes.map((b) => b.querySelector('.num')?.textContent), ['1', '3']);
        assert.equal(shadow().querySelector('.tag'), null);
    });

    test('one element on its own is named, and the finding\'s others faded', () => {
        inPage(HL.show(targets, { label: 'Images need alt text', tone: 'fail', focus: targets[1], solo: true, focusLabel: 'Images need alt text · 3 of 3' }));
        const boxes = Array.from(shadow().querySelectorAll('.box'));
        assert.deepEqual(boxes.map((b) => b.classList.contains('dim')), [true, false]);
        assert.ok(boxes[1].classList.contains('solo'));
        assert.equal(boxes[1].querySelector('.tag').textContent, 'Images need alt text · 3 of 3');
        assert.equal(boxes[1].querySelector('.num'), null, 'the label says its number');
    });

    test('one element of several, kept alone, still shows its number', () => {
        inPage(HL.show([targets[1]], { label: 'Images need alt text' }));
        assert.equal(shadow().querySelector('.num').textContent, '3');
    });

    test('a single element needs no number', () => {
        inPage(HL.show(HL.targetsOf([{ target: ['img.a1'] }]), { label: 'One' }));
        assert.equal(shadow().querySelector('.num'), null);
    });
});

describe('which elements can be highlighted', () => {
    test('every element a finding lists, not only the first fifty', () => {
        const many = HL.targetsOf(Array.from({ length: 60 }, (_, i) => ({ target: ['#i' + i] })));
        assert.equal(many.length, 60);
        assert.deepEqual([many[59].n, many[59].o], [60, 60]);
    });

    test('the page itself (its title, its language) is not drawn, though it keeps its number', () => {
        for (const s of ['html', 'html > head > title', 'meta[name="viewport"]']) assert.equal(HL.isPageLevel(s), true, s);
        for (const s of ['body', 'html > body > main > img', '#title', 'div.title']) assert.equal(HL.isPageLevel(s), false, s);
        assert.deepEqual(HL.targetsOf([{ target: ['html'] }, { target: ['#a'] }]).map((t) => [t.s, t.n]), [['#a', 2]]);
    });
});
