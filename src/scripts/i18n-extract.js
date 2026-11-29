'use strict';

/**
 * The extension interface's English strings, the keys of its translation
 * catalogs (extension/locales/<lang>.json): the text and label attributes
 * of its markup, as ui-i18n.js's translateMarkup reads them, and every
 * t('…') and msg('…') in its scripts. Used by the catalogs' test and by
 * npm run i18n:check.
 */

const fs = require('fs');
const path = require('path');

const EXT = path.join(__dirname, '..', '..', 'extension');
const MARKUP = ['ui.html', 'popup.html', 'panel.html'];
const SCRIPTS = ['main.js', 'main-issues-table.js', 'theme-toggle.js', 'screenshot-dialog.js'];

function markupKeys() {
    const { JSDOM } = require('jsdom');
    const I18N = require('../shared/ui-i18n.js');
    const keys = new Set();
    for (const file of MARKUP) {
        const { document } = new JSDOM(fs.readFileSync(path.join(EXT, file), 'utf8')).window;
        // Every key translateMarkup looks up, as it looks it up.
        const spy = new Proxy({}, { getOwnPropertyDescriptor: (target, key) => { keys.add(String(key)); return undefined; } });
        I18N.createI18n({ locale: 'de', catalogs: { de: spy } }).translateMarkup(document.body);
    }
    return keys;
}

// The string in t('…') or msg('…'): single-quoted, its escapes read.
const CALL = /\b(?:t|msg)\(\s*'((?:[^'\\]|\\.)*)'/g;

function scriptKeys() {
    const keys = new Set();
    for (const file of SCRIPTS) {
        const src = fs.readFileSync(path.join(EXT, file), 'utf8');
        for (const m of src.matchAll(CALL)) keys.add(m[1].replace(/\\(.)/g, '$1'));
    }
    return keys;
}

/** Every key, sorted. */
function extractKeys() {
    return [...new Set([...markupKeys(), ...scriptKeys()])].sort((a, b) => a.localeCompare(b));
}

/** The placeholders a message uses, {name} and plural counts, sorted. */
// A placeholder is {name}, or the {name, plural, …} a count picks forms by;
// a plural form's own braces (other {…}) are not one.
const PLACEHOLDER = /(?<!(?:zero|one|two|few|many|other|=\d+)\s*)\{(\w+)(?=\}|\s*,)/g;

function placeholdersOf(text) {
    return [...new Set([...String(text).matchAll(PLACEHOLDER)].map((m) => m[1]))].sort();
}

module.exports = { EXT, extractKeys, placeholdersOf, LANGUAGES: ['de', 'es', 'fr', 'ja'] };
