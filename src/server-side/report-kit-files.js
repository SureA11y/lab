'use strict';

/**
 * The report guide and agent kit as files, for what Node packs: a queue
 * run's zip, a batch's, a CLI run folder. The same text as the app's
 * downloads (src/shared/report-kit.js), its guide for people drawn as HTML.
 */

const fs = require('fs');
const path = require('path');
const { GUIDE_FOLDER } = require('../shared/report-guide');
const { SOURCES, buildReportKit } = require('../shared/report-kit');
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

module.exports = { guideSources, asFiles, reportKitFiles, reportKitForFile };
