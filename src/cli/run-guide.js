'use strict';

/**
 * How to read a run, written into its folder beside payload.json: the same
 * guide and agent kit as a report downloaded from the app, naming the files
 * this run wrote.
 */

const fs = require('fs');
const path = require('path');
const { reportKitFiles } = require('../server-side/report-kit-files');

const RUN_FILES = [
    ['payload.json', 'The report as data, for programs and for opening it in surea11y scanner, which shows it as a report.'],
    ['summary.md', 'The run in short: whether it completed, its numbers, and what changed since the baseline when it had one.'],
    ['comparison.html', 'The comparison with the baseline, to read in any browser.'],
    ['diff.json', 'What changed since the baseline, as data.'],
    ['exports/', 'The results in the formats CI tools read (SARIF, JUnit, EARL), and the conformance report when it was asked for.'],
    ['images/', 'The pictures the report shows: pages, and the elements it found problems on.'],
    ['run.log.jsonl', 'What the run did, step by step, to find out why something went wrong.'],
    ['HOW-TO-READ.html', 'This page.'],
];

const inWords = (parts) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

/** Writes the guide and kit into `outDir` for `payload`; returns how many files. */
function writeRunGuide(outDir, payload, title) {
    const held = RUN_FILES.filter(([name]) => name === 'HOW-TO-READ.html' || fs.existsSync(path.join(outDir, name)));
    const has = (name) => held.some(([n]) => n === name);
    const files = reportKitFiles({
        payload, title, reportJson: 'payload.json', files: held,
        inWords: inWords(['`payload.json` as data', '`summary.md` in short', has('comparison.html') && '`comparison.html` against the baseline', has('images/') && '`images/`'].filter(Boolean)),
    });
    for (const { name, text } of files) {
        fs.mkdirSync(path.dirname(path.join(outDir, name)), { recursive: true });
        fs.writeFileSync(path.join(outDir, name), text, 'utf8');
    }
    return files.length;
}

module.exports = { writeRunGuide, RUN_FILES };
