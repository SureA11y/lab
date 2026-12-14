'use strict';

// What the extension shares with the lab is written once, in src/shared, and
// copied here by npm run build:extension-shared. A copy edited here, or a
// source changed without copying, would have the two apps part ways again.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SHARED = path.join(__dirname, '..', 'src', 'shared');

test('each file the extension shares with the lab is the same as its source', () => {
    const copies = fs.readdirSync(__dirname)
        .filter((f) => /\.(js|css)$/.test(f) && !f.endsWith('.test.js'))
        .filter((f) => fs.existsSync(path.join(SHARED, f)));
    assert.ok(copies.includes('overview-view.js') && copies.includes('overview.css'), `found ${copies.join(', ')}`);
    for (const f of copies) {
        assert.ok(fs.readFileSync(path.join(__dirname, f)).equals(fs.readFileSync(path.join(SHARED, f))),
            `extension/${f} differs from src/shared/${f}: change the source and run npm run build:extension-shared`);
    }
});
