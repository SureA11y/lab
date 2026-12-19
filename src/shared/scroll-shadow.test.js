'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

const { sync, edgesOf, measure, keepScrollShadows, BOXES } = require('./scroll-shadow.js');

// jsdom lays nothing out: each box is given the sizes a browser would.
function setSize(box, { scrollWidth = 100, clientWidth = 100, scrollHeight = 100, clientHeight = 100, scrollTop = 0, scrollLeft = 0 }) {
    const def = (name, value) => Object.defineProperty(box, name, { configurable: true, get: () => value });
    def('scrollWidth', scrollWidth);
    def('clientWidth', clientWidth);
    def('scrollHeight', scrollHeight);
    def('clientHeight', clientHeight);
    let top = scrollTop;
    let left = scrollLeft;
    Object.defineProperty(box, 'scrollTop', { configurable: true, get: () => top, set: (v) => { top = v; } });
    Object.defineProperty(box, 'scrollLeft', { configurable: true, get: () => left, set: (v) => { left = v; } });
}

function domWith(html) {
    return new JSDOM(`<!doctype html><body>${html}</body>`).window;
}

describe('the edges with more past them', () => {
    const box = () => domWith('<div class="table-container" data-box></div>').document.querySelector('[data-box]');

    test('a box whose content fits has none', () => {
        const b = box();
        setSize(b, {});
        assert.equal(edgesOf(b), '');
    });

    test('at the top of a box that scrolls down: the bottom only', () => {
        const b = box();
        setSize(b, { scrollHeight: 900, clientHeight: 400 });
        assert.equal(edgesOf(b), 'bottom');
    });

    test('in the middle: the top and the bottom', () => {
        const b = box();
        setSize(b, { scrollHeight: 900, clientHeight: 400, scrollTop: 250 });
        assert.equal(edgesOf(b), 'top bottom');
    });

    test('at the end: the top only, a fraction of a pixel short of it included', () => {
        const b = box();
        setSize(b, { scrollHeight: 900, clientHeight: 400, scrollTop: 499.5 });
        assert.equal(edgesOf(b), 'top');
    });

    test('sideways: the right at the start, both in the middle, the left at the end', () => {
        const b = box();
        setSize(b, { scrollWidth: 800, clientWidth: 300 });
        assert.equal(edgesOf(b), 'right');
        b.scrollLeft = 200;
        assert.equal(edgesOf(b), 'left right');
        b.scrollLeft = 500;
        assert.equal(edgesOf(b), 'left');
    });

    test('both ways at once: all four edges', () => {
        const b = box();
        setSize(b, { scrollWidth: 800, clientWidth: 300, scrollHeight: 900, clientHeight: 400, scrollTop: 100, scrollLeft: 100 });
        assert.equal(edgesOf(b), 'top bottom left right');
    });

    test('right to left, the start is at the right: more past the left edge there', () => {
        const win = domWith('<div dir="rtl" style="direction: rtl" class="table-container" data-box></div>');
        const b = win.document.querySelector('[data-box]');
        setSize(b, { scrollWidth: 800, clientWidth: 300, scrollLeft: 0 });
        assert.equal(edgesOf(b), 'left');
        b.scrollLeft = -500;
        assert.equal(edgesOf(b), 'right');
    });
});

describe('a box that takes the shadows', () => {
    test('is marked and names its edges, and changes nothing else about itself', () => {
        const win = domWith('<ol class="scan-summary-list" tabindex="0" aria-labelledby="h" data-box><li>One</li></ol>');
        const b = win.document.querySelector('[data-box]');
        setSize(b, { scrollHeight: 900, clientHeight: 400 });
        sync(b);
        assert.equal(b.getAttribute('data-scroll-shadow'), '');
        assert.equal(b.getAttribute('data-scroll-more'), 'bottom');
        // Focus and what assistive technology is told stay as they were.
        assert.equal(b.getAttribute('tabindex'), '0');
        assert.equal(b.getAttribute('aria-labelledby'), 'h');
        assert.equal(b.hasAttribute('role'), false);
        assert.equal(b.hasAttribute('aria-hidden'), false);

        b.scrollTop = 500;
        sync(b);
        assert.equal(b.getAttribute('data-scroll-more'), 'top');
    });

    test('its overlay is given the size of its scrollport and where its padding starts', () => {
        const win = domWith('<div class="src-dialog-body" style="padding: 16px 20px" data-box></div>');
        const b = win.document.querySelector('[data-box]');
        setSize(b, { clientWidth: 978, clientHeight: 630, scrollHeight: 685 });
        measure(b);
        assert.equal(b.style.getPropertyValue('--scroll-shadow-w'), '978px');
        assert.equal(b.style.getPropertyValue('--scroll-shadow-h'), '630px');
        assert.equal(b.style.getPropertyValue('--scroll-shadow-pt'), '16px');
        assert.equal(b.style.getPropertyValue('--scroll-shadow-pl'), '20px');
        assert.equal(b.style.getPropertyValue('--scroll-shadow-pr'), '20px');
        assert.equal(b.style.getPropertyValue('--scroll-shadow-row'), '0');
    });

    test('a box of a fractional height gets an overlay no taller than it, so it does not scroll', () => {
        const win = domWith('<ol class="run-timeline__list" style="display: grid; row-gap: 8px" data-box></ol>');
        const b = win.document.querySelector('[data-box]');
        setSize(b, { clientWidth: 1010, clientHeight: 55, scrollHeight: 55 });
        Object.defineProperty(b, 'offsetWidth', { configurable: true, value: 1010 });
        Object.defineProperty(b, 'offsetHeight', { configurable: true, value: 55 });
        b.getBoundingClientRect = () => ({ top: 0, left: 0, width: 1010, height: 54.5, right: 1010, bottom: 54.5 });
        measure(b);
        assert.equal(b.style.getPropertyValue('--scroll-shadow-h'), '54.5px');
        assert.equal(b.style.getPropertyValue('--scroll-shadow-w'), '1010px');
    });

    test('a box not shown is left to be measured once it is', () => {
        const win = domWith('<div class="src-dialog-body" data-box></div>');
        const b = win.document.querySelector('[data-box]');
        setSize(b, { clientWidth: 0, clientHeight: 0, scrollWidth: 0, scrollHeight: 0 });
        measure(b);
        assert.equal(b.style.getPropertyValue('--scroll-shadow-h'), '');
    });

    test('the top shadow starts under a sticky caption and header', () => {
        const win = domWith('<div class="table-container" data-box><table><caption style="position: sticky">Failures</caption><thead style="position: sticky"><tr><th>Rule</th></tr></thead><tbody></tbody></table></div>');
        const b = win.document.querySelector('[data-box]');
        setSize(b, { clientWidth: 700, clientHeight: 418, scrollHeight: 1800 });
        const rect = (top, height) => () => ({ top, bottom: top + height, height, left: 0, right: 700, width: 700 });
        b.getBoundingClientRect = rect(100, 420);
        b.querySelector('caption').getBoundingClientRect = rect(100, 40);
        b.querySelector('thead').getBoundingClientRect = rect(140, 23);
        measure(b);
        assert.equal(b.style.getPropertyValue('--scroll-shadow-under'), '63px');
    });

    test('a header that scrolls with the rows is not counted', () => {
        const win = domWith('<div class="table-container" data-box><table><thead><tr><th>Rule</th></tr></thead></table></div>');
        const b = win.document.querySelector('[data-box]');
        setSize(b, { clientWidth: 700, clientHeight: 418, scrollHeight: 1800 });
        measure(b);
        assert.equal(b.style.getPropertyValue('--scroll-shadow-under'), '0px');
    });

    test('in a row of flex items, the overlay takes its room back along the row', () => {
        const win = domWith('<div class="mode-switch" style="display: flex; column-gap: 4px" data-box></div>');
        const b = win.document.querySelector('[data-box]');
        setSize(b, { clientWidth: 312, clientHeight: 36, scrollWidth: 360 });
        measure(b);
        assert.equal(b.style.getPropertyValue('--scroll-shadow-row'), '1');
        assert.equal(b.style.getPropertyValue('--scroll-shadow-gap'), '4px');
    });

    test('in a grid, the gap after the overlay is taken back', () => {
        const win = domWith('<ol class="run-timeline__list" style="display: grid; row-gap: 8px" data-box></ol>');
        const b = win.document.querySelector('[data-box]');
        setSize(b, { clientWidth: 600, clientHeight: 280, scrollHeight: 500 });
        measure(b);
        assert.equal(b.style.getPropertyValue('--scroll-shadow-row'), '0');
        assert.equal(b.style.getPropertyValue('--scroll-shadow-gap'), '8px');
    });
});

describe('keeping the shadows up', () => {
    const tick = () => new Promise((resolve) => setTimeout(resolve, 40));

    test('marks the boxes there, follows their scrolling, and takes in boxes drawn later', async () => {
        const win = domWith('<div class="table-container" id="a"></div><div id="later"></div>');
        const doc = win.document;
        const a = doc.getElementById('a');
        setSize(a, { scrollHeight: 900, clientHeight: 400 });
        keepScrollShadows(doc.body);
        await tick();
        assert.equal(a.getAttribute('data-scroll-more'), 'bottom');

        a.scrollTop = 500;
        a.dispatchEvent(new win.Event('scroll'));
        await tick();
        assert.equal(a.getAttribute('data-scroll-more'), 'top');

        const b = doc.createElement('div');
        b.className = 'scan-summary-list';
        setSize(b, { scrollWidth: 800, clientWidth: 300 });
        doc.getElementById('later').append(b);
        await tick();
        await tick();
        assert.equal(b.getAttribute('data-scroll-more'), 'right');
    });

    test('a change to what is in a box is looked at again', async () => {
        const win = domWith('<ul class="scan-members__list" id="a"><li>One</li></ul>');
        const doc = win.document;
        const a = doc.getElementById('a');
        setSize(a, { scrollHeight: 100, clientHeight: 100 });
        keepScrollShadows(doc.body);
        await tick();
        assert.equal(a.getAttribute('data-scroll-more'), '');

        setSize(a, { scrollHeight: 400, clientHeight: 100 });
        a.append(doc.createElement('li'));
        await tick();
        assert.equal(a.getAttribute('data-scroll-more'), 'bottom');
    });

    test('takes the results tables, the scan list and the code panes', () => {
        for (const box of ['.table-container', '.scan-summary-list', '.scan-members__list', '.src-dialog-body', '.axd-body', '.a11y-margins-wrap']) {
            assert.ok(BOXES.split(', ').includes(box), box);
        }
    });
});
