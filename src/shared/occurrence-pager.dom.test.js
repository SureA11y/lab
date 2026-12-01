'use strict';

// A finding's details, one occurrence at a time (occurrence-pager.js).

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const PAGER = require('./occurrence-pager.js');

function body(groups, word = 'Occurrence') {
    let n = 0;
    const html = '<dialog><div class="src-dialog-body">' +
        '<section class="occurrences-common"><h2>For all</h2></section>' +
        groups.map((count, g) => '<section class="occurrence-group"><div class="occurrence-group__head"><h2>Page ' + g + '</h2></div>' +
            Array.from({ length: count }, () => '<div class="example-node"><div class="example-node-header"><h3>' + word + ' ' + (++n) + '</h3></div></div>').join('') +
            '</section>').join('') +
        '</div></dialog>';
    const { document, KeyboardEvent, MouseEvent } = new JSDOM('<!doctype html><body>' + html + '</body>').window;
    return { el: document.querySelector('.src-dialog-body'), document, KeyboardEvent, MouseEvent };
}
const shown = (el) => Array.from(el.querySelectorAll('.example-node')).filter((n) => !n.hidden).map((n) => n.textContent.trim());
const groupsShown = (el) => Array.from(el.querySelectorAll('.occurrence-group')).filter((g) => !g.hidden).length;

describe('occurrence pager', () => {
    test('shows the first, says which, and keeps what they share', () => {
        const { el } = body([2, 1]);
        assert.equal(PAGER.enhance(el), true);
        assert.deepEqual(shown(el), ['Occurrence 1']);
        assert.equal(el.querySelector('.occ-pager-pos').textContent, 'Occurrence 1 of 3');
        assert.equal(el.querySelector('.occ-pager-prev').disabled, true);
        assert.equal(el.querySelector('.occurrences-common').hidden, false);
        assert.equal(groupsShown(el), 1);
    });

    test('steps across the pages they were found on, its buttons and arrow keys alike', () => {
        const { el, document, KeyboardEvent, MouseEvent } = body([2, 1]);
        PAGER.enhance(el);
        el.querySelector('.occ-pager-next').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        assert.deepEqual(shown(el), ['Occurrence 2']);
        el.closest('dialog').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        assert.deepEqual(shown(el), ['Occurrence 3']);
        // Its own page's group, the other hidden.
        const groups = el.querySelectorAll('.occurrence-group');
        assert.deepEqual([groups[0].hidden, groups[1].hidden], [true, false]);
        assert.equal(el.querySelector('.occ-pager-next').disabled, true);
        el.closest('dialog').dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true }));
        assert.deepEqual(shown(el), ['Occurrence 2']);
        void document;
    });

    test('names instances as the list does, once only, and leaves one alone', () => {
        const { el } = body([2], 'Instance');
        PAGER.enhance(el);
        assert.equal(PAGER.enhance(el), false, 'not twice');
        assert.equal(el.querySelectorAll('.occ-pager-bar').length, 1);
        assert.equal(el.querySelector('.occ-pager-pos').textContent, 'Instance 1 of 2');
        assert.equal(el.querySelector('.occ-pager-bar').getAttribute('aria-label'), 'Instances');
        const one = body([1]).el;
        assert.equal(PAGER.enhance(one), false);
        assert.equal(one.querySelector('.occ-pager-bar'), null);
    });

    test('a body copied with its pager (an exported report) is paged again, from its first', () => {
        const { el, MouseEvent } = body([3]);
        PAGER.enhance(el);
        el.querySelector('.occ-pager-next').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        // A copy: the same markup, none of the handlers.
        const host = el.ownerDocument.createElement('div');
        host.innerHTML = el.outerHTML;
        const copy = host.firstChild;
        assert.equal(copy.getAttribute('data-occ-paged'), 'true');
        assert.equal(PAGER.enhance(copy), true);
        assert.equal(copy.querySelectorAll('.occ-pager-bar').length, 1);
        assert.deepEqual(shown(copy), ['Occurrence 1']);
        copy.querySelector('.occ-pager-next').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        assert.deepEqual(shown(copy), ['Occurrence 2']);
    });
});
