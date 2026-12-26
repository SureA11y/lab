'use strict';

/**
 * The saved library (docs/design/saved-library-design.md): reports, batches,
 * workflows and comparisons kept until the user deletes them, each in a folder of its own
 * under A11Y_SAVED_DIR. An entry's saved.json says what it is; the rest are
 * the files a download of it holds (docs/report-package.md), so an entry can
 * be copied, backed up or read by a script.
 *
 * An entry is written in a dot folder and renamed when complete, so a stopped
 * save leaves nothing in the list. Requests name entries by id, which is only
 * ever looked up among the folders found, never joined to a path as it comes.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { sessionStamp, fileStem, writeJsonAtomic, readManifest, runFoldersOfFile, MANIFEST_NAME, CONFIG_SUFFIX } = require('./queue-files');
const { IMAGES_DIR, createBatchImages, packResultImages, imagePathsInFile } = require('./batch-package');
const { summarizePayload, redactMaskedFields, withoutPasswords, maskedFieldsIn, fillMaskedValues, runSpecFrom } = require('./run-queue');
const { configForBatch, isConfig } = require('../shared/batch-config.js');
const { resolveBatch } = require('../shared/batch-rows.js');
const { reportKitForFile, batchKitFiles, comparisonKitFiles } = require('./report-kit-files');

const META_NAME = 'saved.json';
const META_TYPE = 'a11y-saved-entry';
const META_VERSION = 1;
const REPORT_SUFFIX = '.a11y-report.json';
const KINDS = ['report', 'batch', 'workflow', 'comparison'];

const COMPARISON_NAME = 'comparison.json';
const COMPARISON_TYPE = 'a11y-comparison';
const REPORTS_DIR = 'reports';

const MAX_NAME = 200;
const MAX_PROJECT = 100;
const MAX_NOTE = 1000;

const TEMP_PREFIX = '.saving-';
const TEMP_MAX_AGE_MS = 24 * 3600000;

const ENTRY_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
// A picture as a package names it: the types the app writes (report-package.js).
const PICTURE_PATH_RE = /^images\/[A-Za-z0-9_-]+\.(?:jpg|png|gif|webp|svg|bmp|avif|ico)$/;

// A comparison's report, as its zip names it (src/js/comparison-bundle.js).
const REPORT_PATH_RE = /^reports\/[^./\\\u0000-\u001f][^/\\\u0000-\u001f]{0,220}\.a11y-report\.json$/;

function savedError(statusCode, message) {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
}

/** The library's folder: A11Y_SAVED_DIR, from the lab's folder and `~` allowed, else ~/surea11y-saved. */
function savedDirFrom(env = process.env, home = os.homedir()) {
    const given = String(env.A11Y_SAVED_DIR || '').trim();
    if (!given) return path.join(home, 'surea11y-saved');
    if (given === '~') return home;
    if (/^~[\\/]/.test(given)) return path.join(home, given.slice(2));
    return path.resolve(__dirname, '..', '..', given);
}

function text(value, max, label) {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') throw savedError(400, `The ${label} must be text.`);
    const trimmed = value.trim();
    if (trimmed.length > max) throw savedError(400, `The ${label} can have ${max} characters at most.`);
    return trimmed;
}

/** What the user says of an entry, checked: { name, project, note }. */
function detailsFrom(input = {}) {
    const name = text(input.name, MAX_NAME, 'name').replace(/\s+/g, ' ');
    if (!name) throw savedError(400, 'Give it a name.');
    return {
        name,
        project: text(input.project, MAX_PROJECT, 'project').replace(/\s+/g, ' '),
        note: text(input.note, MAX_NOTE, 'note'),
    };
}

/** The entry a result was run again from, by id, or null. */
function originId(value) {
    return typeof value === 'string' && ENTRY_ID_RE.test(value) ? value : null;
}

/** Whether a person recorded anything in a report's conformance review. */
function isReviewed(review) {
    const holds = (v) => (typeof v === 'string' ? v.trim() !== '' : !!v && typeof v === 'object' && Object.values(v).some(holds));
    if (!review || typeof review !== 'object') return false;
    const { updatedAt, version, ...said } = review;
    return holds(said);
}

const ranAtOf = (payload) => (typeof payload.timestamp === 'string' && Number.isFinite(Date.parse(payload.timestamp)) ? payload.timestamp : null);

/** The addresses of a report's pages, each once. */
function pagesOf(payload) {
    const pages = new Set();
    for (const scan of Array.isArray(payload.scans) ? payload.scans : []) {
        if (scan && typeof scan.url === 'string' && scan.url) pages.add(scan.url);
    }
    if (!pages.size && typeof payload.url === 'string' && payload.url) pages.add(payload.url);
    return [...pages];
}

function countSteps(actions) {
    let count = 0;
    for (const action of Array.isArray(actions) ? actions : []) {
        if (!action || typeof action !== 'object') continue;
        count += 1 + countSteps(action.actions);
    }
    return count;
}

function workflowName(source) {
    return source && typeof source.scenarioName === 'string' ? source.scenarioName.trim() : '';
}

function reportSummary(payload) {
    const { scans, findings } = summarizePayload(payload);
    return { scans, findings, cancelled: payload.cancelled === true, reviewed: isReviewed(payload.conformanceReview) };
}

function isPlainFileName(name) {
    return typeof name === 'string' && name !== '' && name === path.basename(name) && !name.startsWith('.') && !name.includes('\\');
}

/** saved.json as this module writes it, or null for anything else. */
function parseMeta(raw) {
    let meta;
    try {
        meta = JSON.parse(raw);
    } catch {
        return null;
    }
    if (!meta || meta.type !== META_TYPE || !KINDS.includes(meta.kind) || typeof meta.name !== 'string') return null;
    if (meta.file != null && !isPlainFileName(meta.file)) return null;
    if (meta.configFile != null && !isPlainFileName(meta.configFile)) return null;
    return meta;
}

async function folderBytes(dir) {
    let bytes = 0;
    for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
        const at = path.join(dir, entry.name);
        if (entry.isDirectory()) bytes += await folderBytes(at);
        else if (entry.isFile()) bytes += (await fs.promises.stat(at)).size;
    }
    return bytes;
}

function createSavedLibrary({ dir, reportsRoot = null, now = () => Date.now() } = {}) {
    if (!dir) throw new Error('createSavedLibrary: dir is required');
    // id -> { stamp, meta }: saved.json is read again only when it changes.
    const cache = new Map();

    // One change to an entry at a time: each reads it, then writes it.
    const changing = new Map();
    function inTurn(id, work) {
        const turn = (changing.get(id) || Promise.resolve()).then(work);
        const settled = turn.catch(() => {}).then(() => { if (changing.get(id) === settled) changing.delete(id); });
        changing.set(id, settled);
        return turn;
    }

    // A copy of the file, sharing its disk space where the file system can.
    const copy = (from, to) => fs.promises.copyFile(from, to, fs.constants.COPYFILE_FICLONE);

    async function readEntry(id) {
        const file = path.join(dir, id, META_NAME);
        try {
            const stat = await fs.promises.stat(file);
            const stamp = `${stat.mtimeMs}:${stat.size}`;
            const known = cache.get(id);
            if (known && known.stamp === stamp) return known.meta;
            const meta = parseMeta(await fs.promises.readFile(file, 'utf8'));
            if (!meta) return null;
            if (!Number.isFinite(meta.bytes)) meta.bytes = await folderBytes(path.join(dir, id));
            cache.set(id, { stamp, meta });
            return meta;
        } catch (err) {
            if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) return null;
            throw err;
        }
    }

    async function readAll() {
        let folders;
        try {
            folders = await fs.promises.readdir(dir, { withFileTypes: true });
        } catch (err) {
            if (err && err.code === 'ENOENT') return [];
            throw savedError(500, `The saved folder ${dir} cannot be read: ${err.message}`);
        }
        const ids = folders.filter((f) => f.isDirectory() && ENTRY_ID_RE.test(f.name)).map((f) => f.name);
        const found = await Promise.all(ids.map(async (id) => ({ id, meta: await readEntry(id) })));
        for (const id of cache.keys()) if (!ids.includes(id)) cache.delete(id);
        return found.filter((e) => e.meta);
    }

    /** An entry as the list gives it: its pages and its reports' names are only searched, never sent. */
    function view(id, meta) {
        const { type, version, pages, reports, ...shown } = meta;
        return { id, ...shown };
    }

    async function list() {
        const entries = (await readAll()).map(({ id, meta }) => view(id, meta));
        entries.sort((a, b) => (Date.parse(b.savedAt) || 0) - (Date.parse(a.savedAt) || 0) || (a.id < b.id ? 1 : -1));
        return { dir, bytes: entries.reduce((sum, e) => sum + (e.bytes || 0), 0), entries };
    }

    /** The ids of the entries holding every word of `query`. */
    async function search(query) {
        const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
        const all = await readAll();
        return all.filter(({ meta }) => {
            const held = [meta.name, meta.project, meta.note, meta.workflow, ...(meta.reports || []), ...(meta.pages || [])]
                .filter(Boolean).join('\n').toLowerCase();
            return words.every((w) => held.includes(w));
        }).map(({ id }) => id);
    }

    async function entry(id) {
        const meta = typeof id === 'string' && ENTRY_ID_RE.test(id) ? await readEntry(id) : null;
        if (!meta) throw savedError(404, 'That saved entry is no longer there.');
        return { id, meta, dir: path.join(dir, id) };
    }

    /**
     * Writes an entry: `fill(folder)` puts its files in a dot folder and gives
     * what saved.json says of them, and the folder is renamed when complete.
     */
    async function create(kind, details, fill) {
        const temp = path.join(dir, `${TEMP_PREFIX}${crypto.randomUUID()}`);
        try {
            await fs.promises.mkdir(temp, { recursive: true });
            const about = await fill(temp);
            const savedAt = now();
            const meta = {
                type: META_TYPE,
                version: META_VERSION,
                kind,
                ...details,
                // `revision` counts every change, `content` those to what it holds.
                revision: 1,
                content: 1,
                savedAt: new Date(savedAt).toISOString(),
                ...about,
                bytes: await folderBytes(temp),
            };
            writeJsonAtomic(path.join(temp, META_NAME), meta);
            const stem = fileStem(details.name).toLowerCase().slice(0, 60).replace(/[-.]+$/, '');
            const base = `${sessionStamp(savedAt)}-${stem}`;
            for (let n = 1; ; n += 1) {
                const id = n === 1 ? base : `${base}-${n}`;
                if (fs.existsSync(path.join(dir, id))) continue;
                try {
                    await fs.promises.rename(temp, path.join(dir, id));
                } catch (err) {
                    if (err && (err.code === 'EEXIST' || err.code === 'ENOTEMPTY') && n < 1000) continue;
                    throw err;
                }
                return view(id, meta);
            }
        } catch (err) {
            await fs.promises.rm(temp, { recursive: true, force: true }).catch(() => {});
            if (err && err.code === 'ENOSPC') throw savedError(507, `Not saved: the disk holding ${dir} is full.`);
            if (err && (err.code === 'EACCES' || err.code === 'EPERM' || err.code === 'EROFS')) {
                throw savedError(500, `Not saved: the lab cannot write to ${dir}. A11Y_SAVED_DIR sets another folder.`);
            }
            throw err;
        }
    }

    function writeConfig(folder, stem, config) {
        if (!isConfig(config)) return null;
        const configFile = `${stem}${CONFIG_SUFFIX}`;
        writeJsonAtomic(path.join(folder, configFile), redactMaskedFields(config));
        return configFile;
    }

    /** What saved.json says of a report, from its content. */
    function aboutReport(payload, file, configFile) {
        const pages = pagesOf(payload);
        return {
            file,
            configFile,
            workflow: workflowName(payload),
            ranAt: ranAtOf(payload),
            summary: { ...reportSummary(payload), pages: pages.length },
            pages,
        };
    }

    /**
     * A report the app packed: `readJson()` gives its text and `pictures` are
     * `{ path, write(file) }`. What else a package holds is not taken: a page
     * of it, served from the lab's address, would run as the lab.
     */
    async function saveReport({ readJson, pictures = [] }, input) {
        const details = detailsFrom(input);
        return create('report', details, async (folder) => {
            const raw = await readJson();
            let payload;
            try {
                payload = JSON.parse(raw);
            } catch {
                throw savedError(400, 'That report is not valid JSON.');
            }
            if (!payload || !Array.isArray(payload.scans)) throw savedError(400, 'That is not a report: it has no scans.');
            const stem = fileStem(details.name);
            const file = `${stem}${REPORT_SUFFIX}`;
            await fs.promises.writeFile(path.join(folder, file), raw, 'utf8');
            await writePictures(folder, pictures);
            return { ...aboutReport(payload, file, writeConfig(folder, stem, payload.config)), origin: originId(input.origin) };
        });
    }

    /** What saved.json says of a comparison, from its comparison.json. */
    const aboutComparison = (manifest) => ({
        summary: { reports: manifest.reports.length, context: typeof manifest.context === 'string' ? manifest.context : 'time' },
        reports: manifest.reports.map((r) => String(r.name || path.basename(r.file, REPORT_SUFFIX))),
    });

    function comparisonFrom(manifest, name) {
        const reports = manifest && manifest.type === COMPARISON_TYPE && Array.isArray(manifest.reports) ? manifest.reports : [];
        const names = reports.map((r) => r && r.file);
        if (names.length < 2 || !names.every((f) => typeof f === 'string' && REPORT_PATH_RE.test(f)) || new Set(names).size !== names.length) {
            throw savedError(400, `That is not a comparison: its ${COMPARISON_NAME} must list two reports or more, each once.`);
        }
        // It goes by its entry's name wherever it is opened.
        return { ...manifest, document: { ...manifest.document, title: name } };
    }

    /**
     * A comparison the app packed, with a copy of its reports: `manifest` is
     * its comparison.json, `readReport(file)` a report's text, and `pictures`
     * as in saveReport. The zip's HTML page is not taken.
     */
    async function saveComparison({ manifest, readReport, pictures = [] }, input) {
        const details = detailsFrom(input);
        const arranged = comparisonFrom(manifest, details.name);
        return create('comparison', details, async (folder) => {
            await fs.promises.mkdir(path.join(folder, REPORTS_DIR));
            const pages = new Set();
            for (const { file } of arranged.reports) {
                const raw = await readReport(file);
                let payload = null;
                try {
                    payload = JSON.parse(raw);
                } catch {
                    // Refused below.
                }
                if (!payload || !Array.isArray(payload.scans)) throw savedError(400, `${file} is not a report.`);
                for (const url of pagesOf(payload)) pages.add(url);
                await fs.promises.writeFile(path.join(folder, file), raw, 'utf8');
            }
            await writePictures(folder, pictures);
            writeJsonAtomic(path.join(folder, COMPARISON_NAME), arranged);
            return { file: COMPARISON_NAME, configFile: null, workflow: '', ranAt: null, ...aboutComparison(arranged), pages: [...pages] };
        });
    }

    async function writePictures(folder, pictures) {
        const wanted = pictures.filter((p) => PICTURE_PATH_RE.test(p.path));
        if (wanted.length) await fs.promises.mkdir(path.join(folder, IMAGES_DIR));
        for (const picture of wanted) await picture.write(path.join(folder, picture.path));
    }

    async function saveWorkflow(config, input) {
        const details = detailsFrom(input);
        if (!isConfig(config) || !config.state || typeof config.state !== 'object') throw savedError(400, 'That is not a workflow configuration.');
        return create('workflow', details, async (folder) => aboutWorkflow(config, writeConfig(folder, fileStem(details.name), config)));
    }

    function aboutWorkflow(config, configFile) {
        const spec = config.runSpec || {};
        const rows = config.batch && Array.isArray(config.batch.rows) ? config.batch.rows : [];
        const url = typeof config.url === 'string' && config.url ? config.url : null;
        return {
            file: configFile,
            configFile,
            workflow: workflowName(spec) || (typeof config.state['scenario-name'] === 'string' ? config.state['scenario-name'].trim() : ''),
            ranAt: null,
            summary: { steps: countSteps(spec.actions), rows: rows.length, url },
            pages: [...new Set([url, ...rows.map((r) => r && r.url)].filter((u) => typeof u === 'string' && u))],
        };
    }

    /**
     * Copies a result and the pictures it names from a package folder. One
     * saved before batches were packages links to pictures under the reports
     * folder, which are swept: they are packed into the copy.
     */
    async function copyResult(fromDir, file, folder, toFile) {
        const source = path.join(fromDir, file);
        if (runFoldersOfFile(source, reportsRoot).length) {
            const payload = JSON.parse(await fs.promises.readFile(source, 'utf8'));
            await packResultImages(payload, createBatchImages(folder), { reportsRoot });
            await fs.promises.writeFile(path.join(folder, toFile), JSON.stringify(payload), 'utf8');
        } else {
            await copy(source, path.join(folder, toFile));
        }
        for (const picture of await imagePathsInFile(path.join(folder, toFile))) {
            const from = path.join(fromDir, picture);
            const to = path.join(folder, picture);
            if (fs.existsSync(to) || !fs.existsSync(from)) continue;
            await fs.promises.mkdir(path.dirname(to), { recursive: true });
            await copy(from, to);
        }
    }

    function resultOf(manifest, itemId) {
        const item = manifest ? manifest.items.find((i) => i && i.id === itemId) : null;
        if (!item || !isPlainFileName(item.file)) throw savedError(404, 'That run has no result to save.');
        return item;
    }

    /** One run of a package folder (a queue batch, a saved one) as a report. */
    async function saveRun(fromDir, itemId, input) {
        const details = detailsFrom(input);
        const manifest = readManifest(fromDir);
        const item = resultOf(manifest, itemId);
        return create('report', details, async (folder) => {
            const stem = fileStem(details.name);
            const file = `${stem}${REPORT_SUFFIX}`;
            await copyResult(fromDir, item.file, folder, file);
            const payload = JSON.parse(await fs.promises.readFile(path.join(folder, file), 'utf8'));
            payload.reportName = details.name;
            await fs.promises.writeFile(path.join(folder, file), JSON.stringify(payload), 'utf8');
            // Its row's variables are not in its configuration: they go as a
            // batch of that one row, so the workflow runs again with them.
            const hasVars = item.vars && Object.keys(item.vars).length;
            const config = isConfig(item.config) && hasVars ? configForBatch({ name: item.name, items: [item] }) : item.config;
            const configFile = writeConfig(folder, stem, isConfig(config) ? config : payload.config);
            return { ...aboutReport(payload, file, configFile), origin: originId(manifest.origin && manifest.origin.id) };
        });
    }

    /** A finished batch, each run with its active result alone. */
    async function saveBatch(fromDir, input) {
        const manifest = readManifest(fromDir);
        if (!manifest) throw savedError(404, 'That batch is no longer there.');
        return batchOf(manifest, input, {
            place: async (item, folder) => {
                await copyResult(fromDir, item.file, folder, item.file);
                return JSON.parse(await fs.promises.readFile(path.join(folder, item.file), 'utf8'));
            },
            readConfig: async () => JSON.parse(await fs.promises.readFile(path.join(fromDir, manifest.configFile), 'utf8')),
        });
    }

    /** A batch from its manifest: `place(item, folder)` writes a run's result there and gives it. */
    async function batchOf(manifest, input, { place, readConfig = null, about = {} }) {
        const details = detailsFrom(input);
        const withResults = manifest.items.filter((i) => i && isPlainFileName(i.file));
        if (!withResults.length) throw savedError(409, 'That batch has no results to save.');
        return create('batch', details, async (folder) => {
            const pages = new Set();
            let timestamp = null;
            for (const item of withResults) {
                const payload = await place(item, folder);
                for (const url of pagesOf(payload)) pages.add(url);
                timestamp = ranAtOf(payload);
            }
            const items = manifest.items.filter(Boolean).map((item) => {
                const { versions, candidate, active, previous, runFolders, ownFolders, reruns, lastRerun, ...kept } = item;
                return kept;
            });
            const origin = originId(manifest.origin && manifest.origin.id);
            const kept = { ...manifest, items };
            delete kept.configFile;
            delete kept.origin;
            if (origin) kept.origin = { id: origin };

            let config = null;
            if (readConfig && isPlainFileName(manifest.configFile)) {
                try {
                    config = await readConfig();
                } catch {
                    // Missing or cut short: rebuilt from batch.json below.
                }
            }
            const configFile = writeConfig(folder, fileStem(details.name), isConfig(config) ? config : configForBatch(manifest));
            if (configFile) kept.configFile = configFile;
            writeJsonAtomic(path.join(folder, MANIFEST_NAME), kept);

            const findings = { fail: 0, cantTell: 0, pass: 0 };
            for (const item of withResults) {
                for (const key of Object.keys(findings)) findings[key] += Number(item.findings && item.findings[key]) || 0;
            }
            return {
                file: MANIFEST_NAME,
                configFile,
                workflow: workflowName({ scenarioName: manifest.name }),
                // One run is dated as its report is, saved on its own.
                ranAt: (withResults.length === 1 && timestamp) || manifest.startedAt || null,
                summary: {
                    runs: withResults.length,
                    withoutResult: items.length - withResults.length,
                    scans: withResults.reduce((sum, i) => sum + (Number(i.scans) || 0), 0),
                    findings,
                    pages: pages.size,
                },
                pages: [...pages],
                origin,
                ...about,
            };
        });
    }

    /** The entry a file is in, by id, or null for one elsewhere. */
    async function entryHolding(file) {
        try {
            const [root, at] = await Promise.all([fs.promises.realpath(dir), fs.promises.realpath(file)]);
            const id = path.relative(root, at).split(path.sep)[0];
            return (await entry(id)).id;
        } catch {
            return null;
        }
    }

    /**
     * Where a runner's result comes from: the saved entry its spec was read
     * from, else the first one saved of its `line`, so all of them share it.
     */
    async function runnerAbout(kind, { line, specPath }) {
        const held = await entryHolding(specPath);
        if (held) return { runner: line, origin: held };
        const [latest] = (await list()).entries.filter((e) => e.kind === kind && e.runner === line);
        return { runner: line, origin: latest ? latest.origin || latest.id : null };
    }

    /** Copies a runner's result in, with no password its spec held. */
    async function placeRunnerResult(from, folder, file, extra) {
        await copyResult(from.dir, from.file, folder, file);
        const payload = JSON.parse(await fs.promises.readFile(path.join(folder, file), 'utf8'));
        if (payload.actions) payload.actions = withoutPasswords(payload.actions);
        for (const [key, value] of Object.entries(extra)) if (value) payload[key] = value;
        await fs.promises.writeFile(path.join(folder, file), JSON.stringify(payload), 'utf8');
        return payload;
    }

    /** A run of the command-line runner: `from` is `{ dir, file }`, its payload and images/ (src/cli/save-result.js). */
    async function saveRunnerReport({ from, config, vars, line, specPath }, input) {
        const details = detailsFrom(input);
        const about = await runnerAbout('report', { line, specPath });
        return create('report', details, async (folder) => {
            const stem = fileStem(details.name);
            const file = `${stem}${REPORT_SUFFIX}`;
            const payload = await placeRunnerResult(from, folder, file, { reportName: details.name, config, vars });
            return { ...aboutReport(payload, file, writeConfig(folder, stem, config)), ...about };
        });
    }

    /** A batch of the runner: `sources` gives each item's `{ dir, file }` by its id. */
    async function saveRunnerBatch({ manifest, sources, line, specPath }, input) {
        return batchOf(manifest, input, {
            place: (item, folder) => placeRunnerResult(sources.get(item.id), folder, item.file, { config: item.config, vars: item.vars }),
            about: await runnerAbout('batch', { line, specPath }),
        });
    }

    /** A saved batch's runs, in their order. */
    async function runsOf(id) {
        const found = await entry(id);
        if (found.meta.kind !== 'batch') throw savedError(400, 'Only a batch has runs.');
        const manifest = readManifest(found.dir);
        if (!manifest) throw savedError(500, 'The runs of that batch cannot be read.');
        return manifest.items.filter(Boolean).map((i) => ({
            id: i.id,
            name: i.name,
            url: i.url || null,
            vars: i.vars || null,
            status: i.status,
            file: isPlainFileName(i.file) ? i.file : null,
            startedAt: i.startedAt || null,
            finishedAt: i.finishedAt || null,
            scans: i.scans ?? null,
            findings: i.findings || null,
            error: i.error || null,
        }));
    }

    /** Changes an entry's name, project and note, from the revision last seen. */
    function setDetails(id, input = {}) {
        return inTurn(id, async () => {
            const { meta, dir: folder } = await entry(id);
            const details = detailsFrom(input);
            if (Number(input.revision) !== meta.revision) {
                throw savedError(409, 'It was changed from somewhere else meanwhile. The list now shows it as it is: make your change again.');
            }
            // A report goes by its entry's name wherever it is opened.
            if (meta.kind === 'report' && details.name !== meta.name) {
                const payload = await reportIn(folder, meta);
                payload.reportName = details.name;
                writeReport(folder, meta, payload);
            }
            if (meta.kind === 'comparison' && details.name !== meta.name) {
                writeJsonAtomic(path.join(folder, meta.file), comparisonFrom(await reportIn(folder, meta), details.name));
            }
            return change(id, folder, meta, details);
        });
    }

    async function reportIn(folder, meta) {
        try {
            return JSON.parse(await fs.promises.readFile(path.join(folder, meta.file), 'utf8'));
        } catch (err) {
            throw savedError(500, `Its file ${meta.file} cannot be read: ${err.message}`);
        }
    }

    // Replaced whole, and as compact as it was saved: a report can be large.
    function writeReport(folder, meta, payload) {
        const temp = path.join(folder, `.${meta.file}.tmp`);
        fs.writeFileSync(temp, JSON.stringify(payload), 'utf8');
        fs.renameSync(temp, path.join(folder, meta.file));
    }

    async function change(id, folder, meta, about) {
        const next = { ...meta, ...about, revision: meta.revision + 1 };
        next.bytes = await folderBytes(folder) - (await fs.promises.stat(path.join(folder, META_NAME))).size;
        writeJsonAtomic(path.join(folder, META_NAME), next);
        cache.delete(id);
        return view(id, next);
    }

    /**
     * Saves over an entry's content, from the `content` count it was opened
     * at: `write(meta, folder, details)` changes its file and gives what
     * saved.json then says of it.
     */
    function saveOver(id, kind, input, write) {
        return inTurn(id, async () => {
            const { meta, dir: folder } = await entry(id);
            if (meta.kind !== kind) throw savedError(400, `That entry is not a ${kind}.`);
            const details = detailsFrom(input);
            const content = meta.content || 1;
            if (Number(input.content) !== content) throw savedError(409, 'It was saved from somewhere else since you opened it.');
            const about = await write(meta, folder, details);
            return change(id, folder, meta, { ...details, ...about, content: content + 1, savedAt: new Date(now()).toISOString() });
        });
    }

    /** A workflow, changed in the editor. */
    async function saveOverWorkflow(id, config, input = {}) {
        if (!isConfig(config) || !config.state || typeof config.state !== 'object') throw savedError(400, 'That is not a workflow configuration.');
        return saveOver(id, 'workflow', input, (meta, folder) => {
            writeJsonAtomic(path.join(folder, meta.configFile), redactMaskedFields(config));
            return aboutWorkflow(config, meta.configFile);
        });
    }

    /**
     * A report's review. Its scans stay as they were saved: the record of what
     * was found is never written over.
     */
    async function saveOverReview(id, review, input = {}) {
        if (review !== null && (typeof review !== 'object' || Array.isArray(review))) throw savedError(400, 'That is not a review.');
        return saveOver(id, 'report', input, async (meta, folder, details) => {
            const payload = await reportIn(folder, meta);
            payload.reportName = details.name;
            if (review) payload.conformanceReview = review;
            else delete payload.conformanceReview;
            writeReport(folder, meta, payload);
            return { summary: { ...meta.summary, reviewed: isReviewed(review) } };
        });
    }

    /**
     * A comparison's arrangement: its order, what its reports are, its notes.
     * The reports it holds stay the same ones, as they were saved.
     */
    async function saveOverComparison(id, manifest, input = {}) {
        return saveOver(id, 'comparison', input, async (meta, folder, details) => {
            const arranged = comparisonFrom(manifest, details.name);
            const filesOf = (m) => JSON.stringify(m.reports.map((r) => r.file).sort());
            if (filesOf(arranged) !== filesOf(await reportIn(folder, meta))) {
                throw savedError(400, 'Its reports are not the ones that were saved: save it as a new entry.');
            }
            writeJsonAtomic(path.join(folder, meta.file), arranged);
            return aboutComparison(arranged);
        });
    }

    /**
     * What runs an entry again: `{ name, runs, config, withoutWorkflow }`, each
     * run as `{ spec, name, url, row, config }`. A batch's from its rows, a
     * report's or a workflow's from its configuration and the batch in it.
     */
    async function runsAgain(id) {
        const { meta, dir: folder } = await entry(id);
        const read = async () => {
            if (!meta.configFile) return null;
            try {
                const config = JSON.parse(await fs.promises.readFile(path.join(folder, meta.configFile), 'utf8'));
                return isConfig(config) ? config : null;
            } catch {
                return null;
            }
        };
        const config = await read();
        const runOf = ({ name, url: given, vars, row = null }, from) => {
            // An address typed without its scheme runs as the form runs it.
            const url = given && !/^https?:/i.test(given) ? `http://${given}` : given;
            const spec = { ...runSpecFrom(from.runSpec), ...(name ? { scenarioName: name } : {}), ...(url ? { url } : {}) };
            delete spec.vars;
            if (vars && Object.keys(vars).length) spec.vars = vars;
            const { batch, ...own } = from;
            return {
                spec,
                name: spec.scenarioName || null,
                url: spec.url || null,
                row,
                config: {
                    ...own,
                    url: spec.url || null,
                    state: { ...own.state, ...(spec.url ? { 'url-input': spec.url } : {}), ...(name ? { 'scenario-name': name } : {}) },
                    runSpec: { ...own.runSpec, url: spec.url, scenarioName: spec.scenarioName, ...(spec.vars ? { vars: spec.vars } : {}) },
                },
            };
        };
        const kept = (runs, withoutWorkflow = 0) => {
            const able = runs.filter((r) => Array.isArray(r.spec.actions) && r.spec.actions.length);
            if (!able.length) throw savedError(400, 'It kept no workflow to run again.');
            return { name: meta.name, origin: { id, name: meta.name, project: meta.project }, config, runs: able, withoutWorkflow: withoutWorkflow + runs.length - able.length };
        };

        if (meta.kind === 'batch') {
            const manifest = readManifest(folder);
            if (!manifest) throw savedError(500, 'The runs of that batch cannot be read.');
            const items = manifest.items.filter(Boolean);
            const able = items.filter((i) => isConfig(i.config) && !i.imported);
            return kept(able.map((i) => runOf(i, i.config)), items.length - able.length);
        }
        if (!config) throw savedError(400, 'It kept no workflow to run again.');
        const rows = config.batch && config.batch.enabled !== false && Array.isArray(config.batch.rows) ? config.batch.rows : [];
        if (!rows.length) return kept([runOf({ url: config.url }, config)]);
        const batch = resolveBatch({ rows, namePattern: config.batch.namePattern || '', workflowUrl: config.url || '', workflow: config.runSpec });
        if (!batch.ok) throw savedError(400, `Its batch cannot run: ${batch.errors.slice(0, 3).join(' ')} Open it to put it right.`);
        return kept(batch.runs.map((r) => runOf(r, config)));
    }

    /** The hidden values running it again needs, as the queue asks for them. */
    async function hiddenValuesOf(id) {
        return { fields: maskedFieldsIn((await runsAgain(id)).runs) };
    }

    /** Its runs as the queue takes them, with the hidden values typed again. */
    async function queueItemsOf(id, values = null) {
        const again = await runsAgain(id);
        const typed = values && typeof values === 'object' ? values : {};
        const items = again.runs.map(({ spec, row, config }) => {
            const run = fillMaskedValues(spec, typed);
            if (!run) throw savedError(400, 'Type every hidden value to run this again.');
            return { run, row, config };
        });
        return { items, name: again.name, config: again.config, origin: again.origin, withoutWorkflow: again.withoutWorkflow };
    }

    /** Puts several entries in one project ('' for none). */
    async function setProject(ids, project) {
        const value = text(project, MAX_PROJECT, 'project').replace(/\s+/g, ' ');
        const changed = [];
        for (const id of ids) {
            await inTurn(id, async () => {
                const e = await entry(id).catch(() => null);
                if (!e) return;
                writeJsonAtomic(path.join(e.dir, META_NAME), { ...e.meta, project: value, revision: e.meta.revision + 1 });
                cache.delete(id);
                changed.push(id);
            });
        }
        return { changed, missing: ids.length - changed.length };
    }

    async function remove(ids) {
        const deleted = [];
        const failed = [];
        for (const id of ids) {
            const found = await entry(id).catch(() => null);
            // Already gone is what was asked for.
            if (!found) continue;
            try {
                // Out of the list first, so an entry is never half there.
                const temp = path.join(dir, `${TEMP_PREFIX}${crypto.randomUUID()}`);
                await inTurn(id, () => fs.promises.rename(found.dir, temp));
                cache.delete(id);
                deleted.push(id);
                await fs.promises.rm(temp, { recursive: true, force: true });
            } catch (err) {
                // Deleted from elsewhere meanwhile.
                if (err && err.code === 'ENOENT') continue;
                if (!deleted.includes(id)) failed.push({ id, name: found.meta.name, error: err.message });
            }
        }
        return { deleted, failed };
    }

    /**
     * What a download of an entry holds: `{ name, single, files }`, each file
     * at its path. `single` for a workflow, which is one file. `runId` picks
     * one run of a batch.
     */
    async function packageOf(id, runId = null) {
        const { meta, dir: folder } = await entry(id);
        const has = (rel) => fs.existsSync(path.join(folder, rel));
        if (meta.kind === 'workflow') return { name: meta.name, dir: folder, single: true, files: [meta.configFile].filter(has) };
        let names;
        let name = meta.name;
        let extra = [];
        if (runId) {
            const item = resultOf(readManifest(folder), runId);
            names = [item.file, ...await imagePathsInFile(path.join(folder, item.file))];
            name = item.name || name;
            if (isConfig(item.config)) extra = [{ name: `${fileStem(name)}${CONFIG_SUFFIX}`, text: JSON.stringify(redactMaskedFields(item.config), null, 2) }];
        } else {
            const top = (await fs.promises.readdir(folder, { withFileTypes: true }))
                .filter((f) => f.isFile() && !f.name.startsWith('.') && f.name !== META_NAME).map((f) => f.name);
            const inside = async (sub) => (await fs.promises.readdir(path.join(folder, sub)).catch(() => []))
                .filter((f) => !f.startsWith('.')).map((f) => `${sub}/${f}`);
            names = [...top, ...(meta.kind === 'comparison' ? await inside(REPORTS_DIR) : []), ...await inside(IMAGES_DIR)];
        }
        const files = names.filter(has);
        return { name, dir: folder, single: false, files, extra: [...extra, ...await guideOf(meta, folder, files, extra, runId)] };
    }

    const IMAGES_ROW = ['images/', 'The pictures the report shows: pages, and the elements it found problems on.'];
    const CONFIG_ROW = (file) => [file, 'The workflow that made it, to run it again.'];
    const GUIDE_ROW = ['HOW-TO-READ.html', 'This page.'];

    /**
     * How to read what a download of an entry holds (report-kit-files.js),
     * or [] when it cannot be written: a download is never refused for it.
     */
    async function guideOf(meta, folder, files, extra, runId) {
        const hasImages = files.some((f) => f.startsWith(`${IMAGES_DIR}/`));
        const configs = [...files.filter((f) => f.endsWith(CONFIG_SUFFIX)), ...extra.map((f) => f.name)].map(CONFIG_ROW);
        try {
            if (runId || meta.kind === 'report') {
                const reportJson = files.find((f) => f.endsWith('.json') && !f.endsWith(CONFIG_SUFFIX) && f !== MANIFEST_NAME && !f.includes('/'));
                if (!reportJson) return [];
                return reportKitForFile(path.join(folder, reportJson), {
                    title: meta.name, reportJson,
                    files: [[reportJson, 'The report as data, for programs and for opening it in surea11y scanner, which shows it as a report.'], ...(hasImages ? [IMAGES_ROW] : []), ...configs, GUIDE_ROW],
                    inWords: `\`${reportJson}\` as data${hasImages ? ', and `images/`' : ''}`,
                });
            }
            if (meta.kind === 'batch') return await batchKitFiles(folder, readManifest(folder), { configFile: configs.length ? configs[0][0] : null });
            if (meta.kind === 'comparison') {
                const manifest = JSON.parse(await fs.promises.readFile(path.join(folder, COMPARISON_NAME), 'utf8'));
                return comparisonKitFiles(folder, manifest);
            }
        } catch {
            // Too large to read whole, or not readable: the download goes without.
        }
        return [];
    }

    /** The file of an entry the app may read: its JSON or a picture. */
    async function fileOf(id, rel) {
        const { dir: folder } = await entry(id);
        const allowed = PICTURE_PATH_RE.test(rel) || REPORT_PATH_RE.test(rel) || (isPlainFileName(rel) && rel.endsWith('.json') && rel !== META_NAME);
        if (!allowed || !fs.existsSync(path.join(folder, rel))) throw savedError(404, 'No such file.');
        return { root: folder, rel };
    }

    /** Removes what saves and deletes cut short left behind. */
    async function sweep() {
        const names = await fs.promises.readdir(dir).catch(() => []);
        for (const name of names.filter((n) => n.startsWith(TEMP_PREFIX))) {
            const at = path.join(dir, name);
            const stat = await fs.promises.stat(at).catch(() => null);
            if (stat && now() - stat.mtimeMs > TEMP_MAX_AGE_MS) await fs.promises.rm(at, { recursive: true, force: true }).catch(() => {});
        }
    }

    return { dir, list, search, entry, saveReport, saveWorkflow, saveComparison, saveRun, saveBatch, saveRunnerReport, saveRunnerBatch, saveOverWorkflow, saveOverReview, saveOverComparison, hiddenValuesOf, queueItemsOf, runsOf, setDetails, setProject, remove, packageOf, fileOf, sweep };
}

module.exports = { createSavedLibrary, savedDirFrom, savedError, META_NAME, REPORT_SUFFIX, COMPARISON_NAME, MAX_NAME, MAX_PROJECT, MAX_NOTE };
