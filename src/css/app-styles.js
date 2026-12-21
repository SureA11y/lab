'use strict';

// The app's stylesheet, in parts, in the order index.html links them: a rule
// of a later part overrides one of an earlier part as a later rule of one file
// would, so the order is part of the styles. Tests, build:report and the
// mockup build read the parts as one text with readAppCss().

const fs = require('fs');
const path = require('path');

const APP_STYLESHEETS = [
    'tokens.css',
    'layout.css',
    'custom-steps.css',
    'controls.css',
    'results.css',
    'log-and-dialogs.css',
    'live.css',
    'steps-builder.css',
    'metrics.css',
    'rules-catalog.css',
    'print-and-forced-colours.css',
    'compare.css',
    'saved.css',
    'panels.css',
    'conformance-review.css',
    'chat.css'
];

// Stylesheets the lab shares with the extension (src/shared, copied into it by
// build:extension-shared), each linked just before the app's part named here,
// so that part can lay out what it styles. The report takes them whole.
const SHARED_STYLESHEETS = { 'overview.css': 'results.css', 'occurrence.css': 'results.css' };
const SHARED_DIR = path.join(__dirname, '..', 'shared');

// The stylesheets of the lab's other pages, by page: not parts of the app's.
const PAGE_STYLESHEETS = {
    'guide.html': ['guide.css']
};

/** The app's stylesheets in the order index.html links them: shared ones and the app's parts. */
function appStylesheetPaths() {
    return APP_STYLESHEETS.flatMap((name) => [
        ...Object.keys(SHARED_STYLESHEETS).filter((shared) => SHARED_STYLESHEETS[shared] === name).map((shared) => path.join(SHARED_DIR, shared)),
        path.join(__dirname, name)
    ]);
}

function readAppCss() {
    return appStylesheetPaths().map((file) => fs.readFileSync(file, 'utf8')).join('\n');
}

// The rules the exported report shares with the app are written once, in the
// app's stylesheet, between these markers (any number of blocks, in any part).
// build:report copies them into the report's stylesheet, so they cannot drift:
//
//   /* report:shared:start - what it is for */
//   ...rules (or whole @media blocks)...
//   /* report:shared:end */
//
// What only the report needs (its page, header and theme switch) stays in
// src/report/report.css.
const SHARED_BLOCK = /\/\* report:shared:start[^]*?\*\/([^]*?)\/\* report:shared:end \*\//g;

function sharedBlocks(css) {
    return [...css.matchAll(SHARED_BLOCK)].map((m) => m[1].trim());
}

/** The rules the app and the report share, as written in the app's stylesheet. */
function readSharedCss() {
    const whole = Object.keys(SHARED_STYLESHEETS).map((name) => fs.readFileSync(path.join(SHARED_DIR, name), 'utf8').trim());
    return whole.concat(APP_STYLESHEETS
        .flatMap((name) => sharedBlocks(fs.readFileSync(path.join(__dirname, name), 'utf8'))))
        .join('\n\n');
}

/** The report's stylesheet before minifying: what it shares with the app, then its own. */
function readReportCss() {
    const own = fs.readFileSync(path.join(__dirname, '..', 'report', 'report.css'), 'utf8');
    return readSharedCss() + '\n\n' + own;
}

module.exports = {APP_STYLESHEETS, SHARED_STYLESHEETS, PAGE_STYLESHEETS, readAppCss, readSharedCss, readReportCss, sharedBlocks};
