'use strict';

const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

const { ACTION_DEFINITIONS } = require('../workflow/action-definitions.js');

let createActionsBuilder;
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
});

function editor(action) {
    const actionsEl = win.document.createElement('div');
    const toolbarEl = win.document.createElement('div');
    win.document.body.append(actionsEl, toolbarEl);
    const builder = createActionsBuilder({ defs: ACTION_DEFINITIONS, actionsEl, toolbarEl, options: { useHorizontalStepper: false } });
    builder.loadActions([action], { clearFirst: true, focusFirst: false, injectDefaultWhenEmpty: false });
    const line = actionsEl.querySelector('.line');
    const field = (name) => line.querySelector(`:scope > .fields > .field[data-field-name="${name}"]`);
    const control = (name) => field(name).querySelector('input, select, textarea');
    const type = (name, value, event = 'input') => {
        control(name).value = value;
        control(name).dispatchEvent(new win.Event(event, { bubbles: true }));
    };
    const error = (name) => (control(name).getAttribute('aria-invalid') === 'true' ? field(name).querySelector('.error').textContent : '');
    return { builder, line, field, control, type, error, saved: () => builder.getValue({ validate: false }).value[0] };
}

describe('an optional choice', () => {
    test('left alone is not saved as its first option', () => {
        const { saved, control } = editor({ type: 'setVar', key: 'section', value: 'Checkout' });
        assert.equal(control('from').value, '');
        assert.ok(!saved().from);
        assert.equal(saved().value, 'Checkout');
    });

    test('a click written without waitUntil keeps none; a new one waits for the load', () => {
        assert.ok(!editor({ type: 'click', selector: '#a' }).saved().waitUntil);
        const { builder } = editor({ type: 'click', selector: '#a' });
        builder.addAction('click');
        assert.equal(builder.getValue({ validate: false }).value[1].waitUntil, 'load');
    });
});

test('a time moves by 500 ms, and any other number by 1', () => {
    for (const [type, def] of Object.entries(ACTION_DEFINITIONS)) {
        for (const [name, field] of Object.entries(def.fields || {})) {
            if (!String(field.type).includes('number')) continue;
            assert.equal(field.step ?? 1, /\(ms\)$/.test(field.alias) ? 500 : 1, `${type}.${name}`);
        }
    }
});

describe('a number field', () => {
    const key = (el, name) => el.dispatchEvent(new win.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));

    test('a time goes up and down by 500 ms, with the keys and the buttons', () => {
        const { field, control, saved } = editor({ type: 'wait', ms: 1000 });
        key(control('ms'), 'ArrowUp');
        assert.equal(control('ms').value, '1500');
        const [less, more] = field('ms').querySelectorAll('button');
        less.click();
        less.click();
        assert.equal(control('ms').value, '500');
        more.click();
        assert.equal(saved().ms, 1000);
    });

    test('keeps a variable, which the keys leave alone', () => {
        const { control, saved } = editor({ type: 'wait', ms: '{var:pause}' });
        key(control('ms'), 'ArrowUp');
        assert.equal(control('ms').value, '{var:pause}');
        assert.equal(saved().ms, '{var:pause}');
        assert.equal(control('ms').getAttribute('aria-valuetext'), '{var:pause}');
    });

    test('says its limits when it is outside them', () => {
        const { builder, type, error } = editor({ type: 'forEachElement', itemsSelector: 'a', concurrency: 1, actions: [{ type: 'wait', ms: 500 }] });
        type('concurrency', '20');
        assert.equal(builder.validate().ok, false);
        assert.match(error('concurrency'), /from 1 to 8/);
    });
});

describe('fields that depend on others', () => {
    test('one the step would not read is hidden, keeps its value and is not checked', () => {
        const { field, control, type, builder } = editor({ type: 'setVar', key: 'a', value: 'x' });
        assert.equal(field('value').hidden, false);
        type('from', 'url', 'change');
        assert.equal(field('value').hidden, true);
        assert.equal(control('value').value, 'x');
        control('value').value = '';
        assert.equal(builder.validate().ok, true);
    });

    test('changed options are counted beside the button that shows them', () => {
        const { line, control } = editor({ type: 'clickByText', text: 'Log in' });
        const note = line.querySelector('.fields-toggle-note');
        assert.equal(note.hidden, true);
        control('optional').checked = true;
        control('optional').dispatchEvent(new win.Event('change', { bubbles: true }));
        assert.equal(note.textContent, '1 changed');
    });
});

describe('errors', () => {
    test('a step that needs one of several fields says so, until one is given', () => {
        const { builder, type, error } = editor({ type: 'click' });
        assert.equal(builder.validate().ok, false);
        assert.match(error('selector'), /selector, a text to click, or both/);
        type('labelText', 'Log in');
        assert.equal(error('selector'), '');
        assert.equal(builder.validate().ok, true);
    });

    test('goes as soon as the field is put right', () => {
        const { builder, type, error } = editor({ type: 'navigate', url: '' });
        builder.validate();
        assert.notEqual(error('url'), '');
        type('url', 'https://example.com');
        assert.equal(error('url'), '');
    });
});
