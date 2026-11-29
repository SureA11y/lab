'use strict';

// The interface's translations (extension/locales/<lang>.json): each has
// every English string the interface shows, none it no longer shows, and
// the same placeholders; and they read as the interface does, plurals too.
// npm run i18n:check lists what a catalog lacks.

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { extractKeys, placeholdersOf, LANGUAGES } = require('../src/scripts/i18n-extract.js');
const I18N = require('../src/shared/ui-i18n.js');

const KEYS = extractKeys();
const catalogOf = (lang) => JSON.parse(fs.readFileSync(path.join(__dirname, 'locales', lang + '.json'), 'utf8'));

describe('interface translations', () => {
    test('the interface shows strings to translate', () => {
        assert.ok(KEYS.length > 200, `${KEYS.length} strings`);
        assert.ok(KEYS.includes('Scan page') && KEYS.includes('{count, plural, one {# element} other {# elements}}'));
    });

    test('the languages offered are the catalogs shipped', () => {
        assert.deepEqual([...I18N.SUPPORTED].sort(), ['en', ...LANGUAGES].sort());
        assert.deepEqual(fs.readdirSync(path.join(__dirname, 'locales')).sort(), LANGUAGES.map((l) => l + '.json').sort());
    });

    for (const lang of LANGUAGES) {
        describe(lang, () => {
            const catalog = catalogOf(lang);

            test('has every string, and none the interface no longer shows', () => {
                assert.deepEqual(KEYS.filter((k) => !(k in catalog)), [], 'missing: run npm run i18n:check');
                assert.deepEqual(Object.keys(catalog).filter((k) => !KEYS.includes(k)), [], 'no longer shown: remove them');
            });

            test('each translation has its English\'s placeholders', () => {
                const bad = Object.entries(catalog)
                    .filter(([en, tr]) => JSON.stringify(placeholdersOf(en)) !== JSON.stringify(placeholdersOf(tr)))
                    .map(([en]) => en);
                assert.deepEqual(bad, []);
            });

            test('every translation is filled in, and plurals resolve', () => {
                const i18n = I18N.createI18n({ locale: lang, catalogs: { [lang]: catalog } });
                for (const [en, tr] of Object.entries(catalog)) {
                    assert.ok(String(tr).trim(), `empty: ${en}`);
                    for (const count of [0, 1, 2, 5]) {
                        // A value for every placeholder the English has, counts as numbers.
                        const values = Object.fromEntries(placeholdersOf(en).map((name) => [name, 'X']));
                        for (const name of Object.keys(values)) if (/count|typical|selected/.test(name)) values[name] = count;
                        const out = i18n.t(en, values);
                        assert.doesNotMatch(out, /\{\w+(,|\})|plural/, `unresolved in ${lang}: ${en} → ${out}`);
                    }
                }
            });
        });
    }

    test('no message is written straight to the screen in English', () => {
        // A status, label or text set from a literal, not through t().
        const RAW = [
            /\bsetStatus\(\s*['`][A-Za-z]/,
            /\bflash(?:Locate|ButtonResult)\([^)]*,\s*['`][A-Za-z]/,
            /\.(?:textContent|title|alt)\s*=\s*['`][A-Za-z]/,
            /setAttribute\('(?:aria-label|title|placeholder|alt)',\s*['`][A-Za-z]/
        ];
        for (const file of ['main.js', 'main-issues-table.js']) {
            const lines = fs.readFileSync(path.join(__dirname, file), 'utf8').split('\n');
            const raw = lines.map((l, i) => [i + 1, l]).filter(([, l]) => RAW.some((re) => re.test(l)) && !/^\s*\/\//.test(l));
            assert.deepEqual(raw.map(([n, l]) => `${file}:${n}: ${l.trim()}`), []);
        }
    });

    test('a counted message picks each language\'s form', () => {
        const key = '{count, plural, one {# scan} other {# scans}}';
        const say = (lang, count) => I18N.createI18n({ locale: lang, catalogs: { [lang]: catalogOf(lang) } }).t(key, { count });
        assert.equal(say('de', 1), '1 Scan');
        assert.equal(say('de', 3), '3 Scans');
        assert.equal(say('fr', 0), '0 analyse');
        assert.equal(say('es', 2), '2 análisis');
        assert.equal(say('ja', 2), '2 件のスキャン');
    });
});
