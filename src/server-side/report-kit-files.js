'use strict';

/**
 * The report guide and agent kit as files, for what Node packs: a queue
 * run's zip, a batch's, a CLI run folder. The same text as the app's
 * downloads (src/shared/report-kit.js), its guide for people drawn as HTML.
 */

const fs = require('fs');
const path = require('path');
const { GUIDE_FOLDER } = require('../shared/report-guide');
const { SOURCES, buildBatchKit, buildReportKit, runSummary } = require('../shared/report-kit');
const { guidePageHtml } = require('../shared/report-guide-page.js');
const { createTextDocument } = require('./text-dom');

let sources = null;
const guideSources = () => (sources ??= Object.fromEntries(SOURCES.map((name) => [name, fs.readFileSync(path.join(GUIDE_FOLDER, name), 'utf8')])));

/** The kit's files as [{ name, text }], HOW-TO-READ.md written as HOW-TO-READ.html. */
function asFiles(kit, title) {
    return Object.entries(kit).map(([name, text]) => (name === 'HOW-TO-READ.md'
        ? { name: 'HOW-TO-READ.html', text: guidePageHtml(text, { title, doc: createTextDocument() }) }
        : { name, text }));
}

/** A report's kit; `files` and `inWords` say what else its package holds (report-kit.js prepare). */
function reportKitFiles({ payload, title = '', reportJson, files, inWords }) {
    return asFiles(buildReportKit({ payload, title, sources: guideSources(), reportJson, files, inWords }), 'How to read this report');
}

/**
 * The kit for a result on disk, or [] when it cannot be read whole: a long
 * run's result can be larger than a string can hold, and its zip goes without.
 */
function reportKitForFile(file, options) {
    let payload;
    try {
        payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
        return [];
    }
    return reportKitFiles({ ...options, payload });
}

const TOO_LARGE = 'Its result is too large to read here: open it in surea11y scanner.';

/**
 * A batch's kit, from its folder and its batch.json: each run's result is
 * read on its own and only its summary kept, since a batch's results
 * together can be larger than memory holds.
 */
async function batchKitFiles(dir, manifest, { configFile = null, files: held = null } = {}) {
    const runs = [];
    for (const item of manifest.items || []) {
        const run = { name: item.name, url: item.url, status: item.status, file: item.file || null, summary: null, why: null };
        if (run.file) {
            try {
                run.summary = runSummary(JSON.parse(await fs.promises.readFile(path.join(dir, run.file), 'utf8')), { title: item.name || '' });
            } catch {
                run.why = TOO_LARGE;
            }
        } else {
            run.why = item.error && item.error.details ? `It did not complete: ${String(item.error.details).slice(0, 300)}` : 'It has no result.';
        }
        runs.push(run);
    }
    const has = (name) => fs.existsSync(path.join(dir, name));
    const files = held || [
        ['batch.json', 'The runs: each one\'s name, address, status and result file, and earlier results of a run that was run again.'],
        ...(runs.some((run) => run.file) ? [['<run>.json', 'Each run\'s result, named in the table above: a report as data, which surea11y scanner opens and shows as a report.']] : []),
        ...(has('images') ? [['images/', 'The pictures the results show, shared by them.']] : []),
        ...(configFile ? [[configFile, 'The workflow and its rows, to run the batch again.']] : []),
        ...(has('metrics.jsonl') ? [['metrics.jsonl', 'How long each run took and what it used, for whoever looks after the scanner.']] : []),
        ['HOW-TO-READ.html', 'This page.'],
    ];
    return asFiles(buildBatchKit({ title: manifest.name || '', date: manifest.startedAt, runs, sources: guideSources(), files }), 'How to read this batch');
}

module.exports = { guideSources, asFiles, reportKitFiles, reportKitForFile, batchKitFiles };
