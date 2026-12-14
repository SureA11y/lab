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
const SCRIPTS = ['main.js', 'main-issues-table.js', 'theme-toggle.js', 'screenshot-dialog.js', 'session-export.js', 'issue-dispersion-view.js', 'overview-view.js', 'occurrence-view.js'];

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
const CALL = /\b(?:t|tr|msg)\(\s*'((?:[^'\\]|\\.)*)'/g;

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
// A message's placeholders: each {name}, and the name a {name, plural, …}
// picks its forms by, with those inside each form; a form's own braces
// (one {…}) are not one. Read by matching braces, as a plural nests.
function placeholdersOf(text) {
    const names = new Set();
    const str = String(text);
    function scan(from, to) {
        let i = from;
        while (i < to) {
            const open = str.indexOf('{', i);
            if (open < 0 || open >= to) return;
            const close = matching(open);
            if (close < 0) return;
            const inner = str.slice(open + 1, close);
            const plural = /^(\w+)\s*,\s*plural\s*,/.exec(inner);
            if (plural) {
                names.add(plural[1]);
                // Each form: a selector, then its text in braces.
                let k = open + 1 + plural[0].length;
                while (k < close) {
                    const formOpen = str.indexOf('{', k);
                    if (formOpen < 0 || formOpen >= close) break;
                    const formClose = matching(formOpen);
                    if (formClose < 0) break;
                    scan(formOpen + 1, formClose);
                    k = formClose + 1;
                }
            } else if (/^\w+$/.test(inner)) {
                names.add(inner);
            }
            i = close + 1;
        }
    }
    function matching(open) {
        let depth = 0;
        for (let k = open; k < str.length; k++) {
            if (str[k] === '{') depth++;
            else if (str[k] === '}' && --depth === 0) return k;
        }
        return -1;
    }
    scan(0, str.length);
    return [...names].sort();
}

module.exports = { EXT, extractKeys, placeholdersOf, LANGUAGES: ['de', 'es', 'fr', 'ja'] };
