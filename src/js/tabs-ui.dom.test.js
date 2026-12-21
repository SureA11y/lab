'use strict';

// The app's sections and their links (src/js/tabs-ui.js); the history itself is
// in tabs-ui.browserspec.js.

const {test, describe, before, beforeEach} = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');

let T;
let dom;

before(async () => {
    dom = new JSDOM('<!doctype html><html><head><title>Lab</title></head><body></body></html>', {pretendToBeVisual: true, url: 'http://127.0.0.1:3000/?report=/r.json'});
    for (const name of ['document', 'history', 'location', 'CustomEvent', 'requestAnimationFrame']) globalThis[name] = dom.window[name];
    globalThis.window = dom.window;
    T = await import('./tabs-ui.js');
});

beforeEach(() => {
    document.title = 'Lab';
    document.body.innerHTML = `
        <a id="mode-run" href="#run">run</a><a id="mode-open" href="#report">open</a>
        <div id="pane-run"></div><div id="pane-open"></div>`;
});

function listen() {
    const seen = [];
    const onChange = (e) => seen.push({
        ...e.detail,
        current: document.querySelector('[aria-current="page"]')?.id,
        reportPaneHidden: document.getElementById('pane-open').hidden,
        title: document.title,
    });
    document.addEventListener('a11ylab:modechange', onChange);
    return {seen, stop: () => document.removeEventListener('a11ylab:modechange', onChange)};
}

const press = (id, init = {}) => {
    const event = new dom.window.MouseEvent('click', {bubbles: true, cancelable: true, ...init});
    document.getElementById(id).dispatchEvent(event);
    return event;
};

describe('the sections', () => {
    test('the pressed link, its pane and the title are already shown when the listeners run', () => {
        T.setupModeSwitch({initialMode: 'run'});
        const {seen, stop} = listen();
        press('mode-open');
        stop();
        assert.deepEqual(seen, [{mode: 'report', fromClick: true, current: 'mode-open', reportPaneHidden: false, title: 'Open report · Lab'}]);
    });

    test('a click says so; a change made from code does not', () => {
        const sections = T.setupModeSwitch({initialMode: 'run'});
        const {seen, stop} = listen();
        press('mode-open');
        sections.setActive('run');
        stop();
        assert.deepEqual(seen.map((s) => s.fromClick), [true, false]);
    });

    test('each change is an entry of the history, with its address; staying is none', () => {
        const sections = T.setupModeSwitch({initialMode: 'run'});
        assert.equal(location.href, 'http://127.0.0.1:3000/?report=/r.json#run');
        const before = history.length;
        press('mode-open');
        press('mode-open');
        sections.setActive('report');
        assert.equal(history.length, before + 1);
        assert.equal(location.href, 'http://127.0.0.1:3000/?report=/r.json#report');
        sections.setActive('run');
        assert.equal(history.length, before + 2);
    });

    test('a click with a modifier is left to the browser', () => {
        T.setupModeSwitch({initialMode: 'run'});
        for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey']) {
            const link = document.getElementById('mode-open');
            let left;
            link.parentNode.addEventListener('click', (e) => { left = !e.defaultPrevented; e.preventDefault(); }, {once: true});
            press('mode-open', {[key]: true});
            assert.equal(left, true, key);
            assert.equal(document.getElementById('pane-open').hidden, true, key);
        }
    });

    test('an address names a section, or none', () => {
        assert.equal(T.modeOfHash('#saved'), 'saved');
        for (const other of ['', '#', '#sc-scan-1', '#constructor']) assert.equal(T.modeOfHash(other), null);
    });
});
