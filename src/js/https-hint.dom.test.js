'use strict';

// An http:// address in Navigate to URL, and the start address: a hint
// offering https://, with a switch, that never makes the workflow invalid.
// Drives the REAL builder under jsdom, same technique as
// actions-builder.css-selector.dom.test.js.

const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

const { ACTION_DEFINITIONS } = require('../workflow/action-definitions.js');

let createActionsBuilder;
let attachHttpsHint;
let httpsFormOf;
let win;

before(async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
    win = dom.window;

    globalThis.window = win;
    for (const key of Object.getOwnPropertyNames(win)) {
        if (key in globalThis) continue;
        try { globalThis[key] = win[key]; } catch { /* getters-only */ }
    }
    globalThis.document = win.document;
    globalThis.CSS = win.CSS || { escape: (s) => String(s) };
    globalThis.getComputedStyle = win.getComputedStyle.bind(win);
    globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    if (!globalThis.IntersectionObserver) {
        globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
    }

    ({ createActionsBuilder } = await import('./actions-builder.module.js'));
    ({ attachHttpsHint, httpsFormOf } = await import('./https-hint.js'));
});

function newBuilder(actions) {
    const actionsEl = win.document.createElement('div');
    const toolbarEl = win.document.createElement('div');
    win.document.body.append(actionsEl, toolbarEl);
    const builder = createActionsBuilder({
        defs: ACTION_DEFINITIONS,
        actionsEl,
        toolbarEl,
        engineCapabilities: null,
        options: { useHorizontalStepper: false },
    });
    builder.loadActions(actions, { clearFirst: true, focusFirst: false, injectDefaultWhenEmpty: false });
    return { builder, actionsEl };
}

const tick = () => new Promise((r) => setTimeout(r, 5));

describe('httpsFormOf', () => {
    test('the https form of a public http address, its path and query kept', () => {
        assert.equal(httpsFormOf('http://wdyc.ch/'), 'https://wdyc.ch/');
        assert.equal(httpsFormOf('  HTTP://shop.example.com/a?b=1#c '), 'https://shop.example.com/a?b=1#c');
        assert.equal(httpsFormOf('http://{var:host}/checkout'), 'https://{var:host}/checkout');
    });

    test('nothing for https, other schemes, local addresses or a bare scheme', () => {
        for (const v of ['https://wdyc.ch/', 'file:///c:/x.html', 'http://localhost:3000/', 'http://127.0.0.1/',
            'http://intranet/', 'http://shop.test/', 'http://', '', null, '{var:start}']) {
            assert.equal(httpsFormOf(v), null, String(v));
        }
    });
});

describe('the hint in Navigate to URL', () => {
    test('shows for an http:// address loaded from a saved workflow, and the step stays valid', async () => {
        const { builder, actionsEl } = newBuilder([{ type: 'navigate', url: 'http://wdyc.ch/news' }]);
        await tick();
        const field = actionsEl.querySelector('.line .field[data-field-name="url"]');
        const hint = field.querySelector('.https-hint');
        assert.ok(hint, 'the hint is there');
        assert.equal(hint.hidden, false);
        assert.match(hint.textContent, /starts with http:\/\//);
        const input = field.querySelector('input');
        assert.ok(input.getAttribute('aria-describedby').split(' ').includes(hint.id));
        assert.equal(builder.validate().ok, true, 'an http address does not block saving or running');
    });

    test('its switch makes the address https://, which the step then holds, and the hint goes', async () => {
        const { builder, actionsEl } = newBuilder([{ type: 'navigate', url: 'http://wdyc.ch/news' }]);
        await tick();
        const field = actionsEl.querySelector('.line .field[data-field-name="url"]');
        field.querySelector('.https-hint-switch').click();
        assert.equal(field.querySelector('input').value, 'https://wdyc.ch/news');
        assert.equal(field.querySelector('.https-hint').hidden, true);
        assert.equal(builder.getValue({ validate: false }).value[0].url, 'https://wdyc.ch/news');
    });

    test('hidden for an https:// or local address, and shown as one is typed', async () => {
        const { actionsEl } = newBuilder([{ type: 'navigate', url: 'https://wdyc.ch/' }]);
        await tick();
        const field = actionsEl.querySelector('.line .field[data-field-name="url"]');
        const hint = field.querySelector('.https-hint');
        assert.equal(hint.hidden, true);
        const input = field.querySelector('input');
        assert.ok(!(input.getAttribute('aria-describedby') || '').includes(hint.id));
        input.value = 'http://wdyc.ch/';
        input.dispatchEvent(new win.Event('input', { bubbles: true }));
        assert.equal(hint.hidden, false);
        input.value = 'http://localhost:8080/';
        input.dispatchEvent(new win.Event('input', { bubbles: true }));
        assert.equal(hint.hidden, true);
    });

    test('no other step field gets it', async () => {
        const { actionsEl } = newBuilder([{ type: 'a11yScan', context: 'http://x.example.com' }]);
        await tick();
        assert.equal(actionsEl.querySelector('.https-hint'), null);
    });
});

describe('the hint on the start address', () => {
    test('follows the field, set by code too once refreshed, and keeps its own description', () => {
        const box = win.document.createElement('div');
        box.innerHTML = '<input id="url-input" aria-describedby="url-error-hint"><span id="url-error-hint"></span>';
        win.document.body.append(box);
        const input = box.querySelector('input');
        const hint = attachHttpsHint(input, { anchor: box.querySelector('#url-error-hint') });
        assert.equal(hint.el.previousElementSibling.id, 'url-error-hint');
        assert.equal(hint.el.hidden, true);
        input.value = 'http://wdyc.ch/';
        hint.refresh();
        assert.equal(hint.el.hidden, false);
        assert.equal(input.getAttribute('aria-describedby'), `url-error-hint ${hint.el.id}`);
        let changes = 0;
        input.addEventListener('change', () => { changes += 1; });
        hint.el.querySelector('button').click();
        assert.equal(input.value, 'https://wdyc.ch/');
        assert.equal(changes, 1, 'the form hears of the switch');
        assert.equal(input.getAttribute('aria-describedby'), 'url-error-hint');
    });
});
