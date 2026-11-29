#!/usr/bin/env node
'use strict';

/**
 * What each interface translation lacks, and what it holds that the
 * interface no longer shows: the work a change to the extension's English
 * leaves for its translators.
 *
 *   npm run i18n:check           report
 *   npm run i18n:check -- --add  also add each missing string to the
 *                                catalogs, in English, to translate there
 */

const fs = require('fs');
const path = require('path');
const { EXT, extractKeys, placeholdersOf, LANGUAGES } = require('./i18n-extract.js');

const add = process.argv.includes('--add');
const keys = extractKeys();
let problems = 0;
for (const lang of LANGUAGES) {
    const file = path.join(EXT, 'locales', lang + '.json');
    const catalog = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    const missing = keys.filter((k) => !(k in catalog));
    const stale = Object.keys(catalog).filter((k) => !keys.includes(k));
    const placeholders = Object.entries(catalog)
        .filter(([en, tr]) => JSON.stringify(placeholdersOf(en)) !== JSON.stringify(placeholdersOf(tr)))
        .map(([en]) => en);
    console.log(`${lang}: ${keys.length - missing.length} of ${keys.length} translated`);
    for (const k of missing) console.log(`  missing      ${k}`);
    for (const k of stale) console.log(`  not shown    ${k}`);
    for (const k of placeholders) console.log(`  placeholders ${k}`);
    problems += missing.length + stale.length + placeholders.length;
    if (add && missing.length) {
        const next = {};
        for (const k of keys) if (k in catalog || missing.includes(k)) next[k] = k in catalog ? catalog[k] : k;
        fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
        console.log(`  added ${missing.length} in English to ${path.relative(process.cwd(), file)}`);
    }
}
process.exitCode = problems && !add ? 1 : 0;
