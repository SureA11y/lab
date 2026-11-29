'use strict';

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const I18N = require('./ui-i18n.js');

describe('ui-i18n', () => {
    test('a language a tag asks for, its region left aside, else English', () => {
        assert.equal(I18N.matchLocale('de-AT'), 'de');
        assert.equal(I18N.matchLocale('pt-BR'), 'en');
        assert.equal(I18N.matchLocale(''), 'en');
        assert.equal(I18N.matchLocale('en-XA'), 'en-XA');
    });

    test('English is the key: a string in no catalog shows as it is', () => {
        const i18n = I18N.createI18n({ locale: 'de', catalogs: { de: { 'Scan page': 'Seite prüfen' } } });
        assert.equal(i18n.t('Scan page'), 'Seite prüfen');
        assert.equal(i18n.t('Not translated yet'), 'Not translated yet');
    });

    test('values by name, a missing one left as its placeholder', () => {
        const i18n = I18N.createI18n({ locale: 'es', catalogs: { es: { 'Kept highlighted: {name}.': 'Resaltado: {name}.' } } });
        assert.equal(i18n.t('Kept highlighted: {name}.', { name: 'Alt text' }), 'Resaltado: Alt text.');
        assert.equal(i18n.t('Hello {who}'), 'Hello {who}');
    });

    test('plurals in ICU syntax, by each language\'s own rules, English\'s in the key', () => {
        const key = '{count, plural, one {# element} other {# elements}}';
        const catalogs = { fr: { [key]: '{count, plural, one {# élément} other {# éléments}}' } };
        const en = I18N.createI18n({ locale: 'en', catalogs });
        assert.equal(en.t(key, { count: 1 }), '1 element');
        assert.equal(en.t(key, { count: 1200 }), '1,200 elements');
        const fr = I18N.createI18n({ locale: 'fr', catalogs });
        // French counts 0 as one.
        assert.equal(fr.t(key, { count: 0 }), '0 élément');
        assert.equal(fr.t(key, { count: 3 }), '3 éléments');
        // Japanese has one form; a language with no entry shows English.
        const ja = I18N.createI18n({ locale: 'ja', catalogs: { ja: { [key]: '{count, plural, other {# 個の要素}}' } } });
        assert.equal(ja.t(key, { count: 1 }), '1 個の要素');
        assert.equal(I18N.createI18n({ locale: 'de', catalogs }).t(key, { count: 2 }), '2 elements');
        // Other placeholders inside a form, and an exact match.
        const k2 = '{count, plural, =0 {No scans of {name}} one {# scan of {name}} other {# scans of {name}}}';
        assert.equal(en.t(k2, { count: 0, name: 'Home' }), 'No scans of Home');
        assert.equal(en.t(k2, { count: 2, name: 'Home' }), '2 scans of Home');
    });

    test('the pseudo-locale accents and lengthens every string, keeping placeholders', () => {
        const i18n = I18N.createI18n({ locale: 'en-XA' });
        const out = i18n.t('Scan {name}', { name: 'Home' });
        assert.match(out, /^\[Ŝçåñ Home ·+\]$/);
        assert.equal(i18n.lang, 'en');
    });

    test('translateTree translates marked text and attributes, and again after a change of language', () => {
        const { document } = new JSDOM('<div id="r"><button data-i18n data-i18n-attr="title aria-label" title="Scan the page" aria-label="Scan">Scan page</button><span data-i18n="Settings">x</span></div>').window;
        const i18n = I18N.createI18n({ locale: 'de', catalogs: { de: { 'Scan page': 'Seite prüfen', 'Scan the page': 'Die Seite prüfen', Scan: 'Prüfen', Settings: 'Einstellungen' } } });
        const root = document.getElementById('r');
        i18n.translateTree(root);
        const btn = root.querySelector('button');
        assert.equal(btn.textContent, 'Seite prüfen');
        assert.equal(btn.getAttribute('title'), 'Die Seite prüfen');
        assert.equal(btn.getAttribute('aria-label'), 'Prüfen');
        assert.equal(root.querySelector('span').textContent, 'Einstellungen');
        i18n.setLocale('en');
        i18n.translateTree(root);
        assert.equal(btn.textContent, 'Scan page');
        assert.equal(btn.getAttribute('aria-label'), 'Scan');
    });
});

describe('ui-i18n: static markup', () => {
    test('every text and label attribute, keeping spacing, leaving translate="no", code and kbd', () => {
        const { document } = new JSDOM(`<div id="r">
            <h2>Check against</h2>
            <label for="x">Include best-practice rules <span class="hint">Advice beyond the standards.</span></label>
            <input id="x" placeholder="e.g. main, #app">
            <legend translate="no">WCAG 2.2</legend>
            <p><kbd>J</kbd> next finding <code>role</code></p>
            <button aria-label="Close" title="Close">×</button>
        </div>`).window;
        const i18n = I18N.createI18n({ locale: 'fr', catalogs: { fr: {
            'Check against': 'Vérifier selon', 'Include best-practice rules': 'Inclure les bonnes pratiques',
            'Advice beyond the standards.': 'Conseils au-delà des normes.', 'e.g. main, #app': 'p. ex. main, #app',
            'next finding': 'constat suivant', Close: 'Fermer', 'WCAG 2.2': 'NE PAS', J: 'NE PAS', role: 'NE PAS'
        } } });
        const root = document.getElementById('r');
        i18n.translateMarkup(root);
        assert.equal(root.querySelector('h2').textContent, 'Vérifier selon');
        assert.equal(root.querySelector('label').textContent, 'Inclure les bonnes pratiques Conseils au-delà des normes.');
        assert.equal(root.querySelector('input').getAttribute('placeholder'), 'p. ex. main, #app');
        assert.equal(root.querySelector('legend').textContent, 'WCAG 2.2');
        assert.equal(root.querySelector('p').textContent, 'J constat suivant role');
        assert.equal(root.querySelector('button').getAttribute('aria-label'), 'Fermer');
        // Again, into English: from the keys kept.
        i18n.setLocale('en');
        i18n.translateMarkup(root);
        assert.equal(root.querySelector('h2').textContent, 'Check against');
        assert.equal(root.querySelector('button').getAttribute('title'), 'Close');
    });
});
