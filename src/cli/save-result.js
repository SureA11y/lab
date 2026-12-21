'use strict';

/**
 * `run-workflow.js --save`: puts a finished run, or a batch as one entry, in
 * the app's saved library (docs/design/saved-library-design.md §5), with the
 * workflow it ran, so the app opens it, compares it and runs it again.
 */

const crypto = require('crypto');
const path = require('path');

const { createSavedLibrary, savedDirFrom, MAX_NAME } = require('../server-side/saved-library');
const { hidePasswords, redactMaskedFields } = require('../server-side/run-queue');
const { REPORTS_ROOT } = require('../server-side/report-paths');
const { fileStem } = require('../server-side/queue-files');
const { configForBatch } = require('../shared/batch-config.js');
const { VIEWPORT_PRESETS } = require('../shared/scan-inputs.js');
const runSpec = require('../shared/run-spec.js');

const libraryOf = () => createSavedLibrary({ dir: savedDirFrom(process.env), reportsRoot: REPORTS_ROOT });

/** A run's workflow as the app's configuration, without its passwords. */
function configFromSpec(spec) {
    const shown = redactMaskedFields(hidePasswords(spec));
    const { config } = runSpec.uiConfigFromRunSpec(shown, { viewportPresets: VIEWPORT_PRESETS });
    return { ...config, runSpec: runSpec.buildRunSpec(shown) };
}

/** Results of the same scenario kept in the same folder are one line, as `--baseline auto` reads them. */
function lineOf(outDir, name) {
    return crypto.createHash('sha256').update(`${path.dirname(outDir)}\n${name}`).digest('hex').slice(0, 16);
}

const detailsOf = (name, options) => ({ name: String(name).slice(0, MAX_NAME), project: options.saveProject || '' });

/** The run in `outDir`, as a report. -> the entry */
async function saveRunResult(outDir, spec, options, library = libraryOf()) {
    const name = spec.scenarioName || spec.url;
    const config = configFromSpec(spec);
    return library.saveRunnerReport({
        from: { dir: outDir, file: 'payload.json' },
        // Starting variables are a Batch row in the app.
        config: spec.vars ? configForBatch({ name, items: [{ name, url: spec.url, vars: spec.vars, config }] }) : config,
        vars: spec.vars,
        line: lineOf(outDir, name),
        specPath: options.specPath,
    }, detailsOf(name, options));
}

/** A batch's folder as one entry; `runs` are checkBatch's, in the order of the manifest's items. -> the entry */
async function saveBatchResult(batchDir, manifest, runs, options, library = libraryOf()) {
    const digits = String(manifest.items.length).length;
    const sources = new Map();
    const items = manifest.items.map((item, i) => {
        const { spec } = runs[i];
        const kept = { ...item, ...(spec.vars ? { vars: spec.vars } : {}), config: configFromSpec(spec) };
        if (!item.file) return kept;
        // One folder for all its results, as the queue keeps them.
        const file = `${String(i + 1).padStart(digits, '0')}-${fileStem(item.name)}.a11y-report.json`;
        sources.set(item.id, { dir: path.join(batchDir, path.dirname(item.file)), file: path.basename(item.file) });
        return { ...kept, file };
    });
    return library.saveRunnerBatch({
        manifest: { ...manifest, items },
        sources,
        line: lineOf(batchDir, manifest.name),
        specPath: options.specPath,
    }, detailsOf(manifest.name, options));
}

module.exports = { configFromSpec, saveRunResult, saveBatchResult };
