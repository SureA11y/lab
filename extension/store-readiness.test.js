'use strict';

// What the stores check before a human reviewer does, held here so a change
// cannot quietly undo it: Chrome's Manifest V3 refuses a string evaluated as
// code in an injected script (the custom CSS and the picker's keys did
// nothing there until page-actions.js), and Firefox's add-on store refuses a
// script it cannot read (over 5 MB) and asks every add-on what data it
// collects.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ACTIONS, pageActionCall } = require('./page-actions.js');

const DIR = __dirname;
const OWN_SCRIPTS = fs.readdirSync(DIR).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js'));

function allScripts(dir = DIR) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) return allScripts(p);
        return e.name.endsWith('.js') && !/\.test\.js$/.test(e.name) ? [p] : [];
    });
}

describe('page actions', () => {
    test('run by name only: a name the list does not have is refused', () => {
        assert.throws(() => pageActionCall('constructor'), /Unknown page action/);
        assert.throws(() => pageActionCall('__proto__'), /Unknown page action/);
        assert.throws(() => pageActionCall('alert(1)'), /Unknown page action/);
    });

    test('their source for Firefox is the function itself, called with its arguments as data', () => {
        for (const name of Object.keys(ACTIONS)) {
            const call = pageActionCall(name, ['a"b', { x: '</script>' }]);
            assert.doesNotThrow(() => new vm.Script(call.code), name);
            assert.equal(call.func, ACTIONS[name]);
        }
    });

    test('injectCss and removeCss put a style in and take it out', () => {
        const { JSDOM } = require('jsdom');
        const { window } = new JSDOM('<!doctype html><head></head><body></body>', { runScripts: 'outside-only' });
        window.eval(pageActionCall('injectCss', ['x-css', 'body{color:red}']).code);
        assert.equal(window.document.getElementById('x-css').textContent, 'body{color:red}');
        assert.equal(window.eval(pageActionCall('hasCss', ['x-css']).code), true);
        window.eval(pageActionCall('removeCss', ['x-css']).code);
        assert.equal(window.document.getElementById('x-css'), null);
    });
});

describe('the extension, for the stores', () => {
    test('its own scripts evaluate no string as code', () => {
        for (const f of OWN_SCRIPTS) {
            const src = fs.readFileSync(path.join(DIR, f), 'utf8');
            assert.doesNotMatch(src, /\(0,\s*eval\)|[^.\w]eval\(|new Function\(/, `${f} evaluates a string as code`);
        }
    });

    test('every script is under the 5 MB Firefox\'s add-on store reads', () => {
        for (const file of allScripts()) {
            const mb = fs.statSync(file).size / 1024 / 1024;
            assert.ok(mb < 5, `${path.relative(DIR, file)} is ${mb.toFixed(2)} MB`);
        }
    });

    test('the Firefox manifest says what data it collects: none', () => {
        const m = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.firefox.json'), 'utf8'));
        assert.deepEqual(m.browser_specific_settings.gecko.data_collection_permissions, { required: ['none'] });
    });

    test('page-actions.js is loaded wherever something injects', () => {
        for (const f of ['popup.html', 'panel.html', 'manifest.json', 'manifest.firefox.json']) {
            assert.match(fs.readFileSync(path.join(DIR, f), 'utf8'), /page-actions\.js/, f);
        }
        assert.match(fs.readFileSync(path.join(DIR, 'background.js'), 'utf8'), /importScripts\([^)]*'page-actions\.js'/);
    });
});

describe('store: the name and description in each language', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const LOCALES = path.join(__dirname, '_locales');
    const KEYS = ['extName', 'extDescription', 'extActionTitle', 'cmdRunScan'];
    const langs = fs.readdirSync(LOCALES).sort();

    test('English is the default, and every language the interface offers has its messages', () => {
        assert.deepEqual(langs, ['de', 'en', 'es', 'fr', 'ja']);
        for (const file of ['manifest.json', 'manifest.chrome.json', 'manifest.firefox.json']) {
            const m = JSON.parse(fs.readFileSync(path.join(__dirname, file), 'utf8'));
            assert.equal(m.default_locale, 'en', file);
            assert.equal(m.name, '__MSG_extName__', file);
            assert.equal(m.description, '__MSG_extDescription__', file);
        }
    });

    for (const lang of ['de', 'en', 'es', 'fr', 'ja']) {
        test(`${lang}: each message, within the stores' limits`, () => {
            const msgs = JSON.parse(fs.readFileSync(path.join(LOCALES, lang, 'messages.json'), 'utf8'));
            assert.deepEqual(Object.keys(msgs).sort(), [...KEYS].sort());
            for (const k of KEYS) assert.ok(String(msgs[k].message || '').trim(), `${lang} ${k}`);
            // The Chrome Web Store's limits: a name of 75 characters, a description of 132.
            assert.ok([...msgs.extName.message].length <= 75, `${lang} name`);
            assert.ok([...msgs.extDescription.message].length <= 132, `${lang} description: ${[...msgs.extDescription.message].length}`);
        });
    }
});
