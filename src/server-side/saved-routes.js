'use strict';

/**
 * HTTP side of the saved library (saved-library.js): /saved.
 *
 * A report or a comparison comes from the page as a zip, streamed to a file rather than held
 * as a request body; a batch or one of its runs is copied from the queue's
 * folder, where it is a package already.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');
const express = require('express');
const JSZip = require('jszip');
const { contentDisposition } = require('./queue-zip');
const { fileStem } = require('./queue-files');
const { savedError, REPORT_SUFFIX, COMPARISON_NAME } = require('./saved-library');

const MB = 1024 * 1024;
const MAX_UPLOAD_BYTES = 1024 * MB;
const MAX_UNPACKED_BYTES = 4096 * MB;
// Longer than this, V8 cannot hold a report's text.
const MAX_REPORT_BYTES = 500 * MB;

/** Passes bytes through, up to `max` counted by `counter`. */
function limited(max, message, counter = { bytes: 0 }) {
    return new Transform({
        transform(chunk, _encoding, done) {
            counter.bytes += chunk.length;
            done(counter.bytes > max ? savedError(413, message) : null, chunk);
        },
    });
}

/** An uploaded zip's files: `{ entries, text(entry), pictures }`, read within the limits. */
async function openZip(file) {
    let zip;
    try {
        zip = await JSZip.loadAsync(await fs.promises.readFile(file));
    } catch {
        throw savedError(400, 'That zip could not be read.');
    }
    const entries = Object.values(zip.files).filter((e) => !e.dir);
    const unpacked = { bytes: 0 };
    return {
        entries,
        async text(entry) {
            const chunks = [];
            await pipeline(entry.nodeStream(), limited(MAX_REPORT_BYTES, 'That report is too large to save.'), async (source) => {
                for await (const chunk of source) chunks.push(chunk);
            });
            const read = Buffer.concat(chunks);
            unpacked.bytes += read.length;
            if (unpacked.bytes > MAX_UNPACKED_BYTES) throw savedError(413, 'That is too large to save.');
            return read.toString('utf8');
        },
        pictures: entries.map((e) => ({
            path: e.name,
            write: (to) => pipeline(e.nodeStream(), limited(MAX_UNPACKED_BYTES, 'That is too large to save.', unpacked), fs.createWriteStream(to)),
        })),
    };
}

/** The report and pictures of an uploaded zip, for saveReport. */
async function reportInZip(file) {
    const { entries, text, pictures } = await openZip(file);
    const reports = entries.filter((e) => !e.name.includes('/') && e.name.endsWith(REPORT_SUFFIX));
    if (reports.length !== 1) throw savedError(400, `A report's zip holds one ${REPORT_SUFFIX} file; this one has ${reports.length}.`);
    return { readJson: () => text(reports[0]), pictures };
}

/** The arrangement, reports and pictures of an uploaded zip, for saveComparison. */
async function comparisonInZip(file) {
    const { entries, text, pictures } = await openZip(file);
    const find = (name) => {
        const entry = entries.find((e) => e.name === name);
        if (!entry) throw savedError(400, `That comparison's zip has no ${name}.`);
        return entry;
    };
    let manifest;
    try {
        manifest = JSON.parse(await text(find(COMPARISON_NAME)));
    } catch (err) {
        throw err.statusCode ? err : savedError(400, `Its ${COMPARISON_NAME} is not valid JSON.`);
    }
    return { manifest, readReport: (name) => text(find(name)), pictures };
}

function idsFrom(value) {
    const ids = Array.isArray(value) ? value.filter((id) => typeof id === 'string') : [];
    if (!ids.length) throw savedError(400, 'Name the saved entries, as { ids: [...] }.');
    return [...new Set(ids)];
}

function registerSavedRoutes(app, library, { queue, logError = console.error } = {}) {
    const answer = (work) => async (req, res) => {
        try {
            const body = await work(req, res);
            if (body !== undefined) res.json(body);
        } catch (err) {
            const status = err && Number.isInteger(err.statusCode) ? err.statusCode : 500;
            if (status >= 500) logError('[saved]', err);
            if (res.headersSent) return res.destroy(err);
            res.status(status).json({ error: err && err.message ? err.message : 'The saved library could not do that.' });
        }
    };
    const body = (req) => (req.body && typeof req.body === 'object' ? req.body : {});

    app.get('/saved', answer((_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        return library.list();
    }));

    app.get('/saved/search', answer(async (req) => ({ ids: await library.search(req.query.q) })));

    // The zip is the body; what the user says of it, in the address.
    const fromZip = (save) => answer(async (req) => {
        const type = String(req.headers['content-type'] || '').split(';')[0].trim();
        if (type !== 'application/zip') throw savedError(415, 'Send it as application/zip.');
        const { name, project, note, origin } = req.query;
        const file = path.join(os.tmpdir(), `surea11y-saved-${crypto.randomUUID()}.zip`);
        try {
            await pipeline(req, limited(MAX_UPLOAD_BYTES, 'That is too large to save.'), fs.createWriteStream(file, { mode: 0o600 }));
            return await save(file, { name, project, note, origin });
        } finally {
            await fs.promises.rm(file, { force: true });
        }
    });
    app.post('/saved/reports', fromZip(async (file, details) => library.saveReport(await reportInZip(file), details)));
    app.post('/saved/comparisons', fromZip(async (file, details) => library.saveComparison(await comparisonInZip(file), details)));

    app.post('/saved/workflows', answer((req) => library.saveWorkflow(body(req).config, body(req))));

    // A batch, or with itemId one of its runs. A running batch waits: saved
    // now, it would hold only the runs done so far.
    app.post('/saved/from-queue', answer((req) => {
        const { sessionId, itemId } = body(req);
        const dir = queue.sessionDir(sessionId);
        if (!dir) throw savedError(404, 'That batch is no longer in the queue.');
        if (itemId) return library.saveRun(dir, itemId, body(req));
        const session = queue.getState({ items: false }).sessions.find((s) => s.id === sessionId);
        if (session && session.state === 'running') throw savedError(409, 'That batch is still running. Save it once it finishes.');
        return library.saveBatch(dir, body(req));
    }));

    app.get('/saved/entries/:id/runs', answer(async (req) => ({ runs: await library.runsOf(req.params.id) })));

    app.post('/saved/entries/:id/runs/:runId/save', answer(async (req) => {
        const { dir } = await library.entry(req.params.id);
        return library.saveRun(dir, req.params.runId, body(req));
    }));

    app.post('/saved/entries/:id/details', answer((req) => library.setDetails(req.params.id, body(req))));

    // Over what the entry holds, from the `content` count it was opened at.
    app.post('/saved/entries/:id/workflow', answer((req) => library.saveOverWorkflow(req.params.id, body(req).config, body(req))));
    app.post('/saved/entries/:id/review', answer((req) => library.saveOverReview(req.params.id, body(req).review ?? null, body(req))));

    app.post('/saved/entries/:id/comparison', answer((req) => library.saveOverComparison(req.params.id, body(req).comparison, body(req))));

    // Run again: a new batch in the queue, which keeps where it came from.
    app.get('/saved/entries/:id/masked-fields', answer((req) => library.hiddenValuesOf(req.params.id)));
    app.post('/saved/entries/:id/rerun', answer(async (req) => {
        const { items, name, config, origin, withoutWorkflow } = await library.queueItemsOf(req.params.id, body(req).values);
        const { sessionId } = queue.addItems(items, { name, config, origin });
        return { sessionId, runs: items.length, withoutWorkflow };
    }));

    app.post('/saved/project', answer((req) => library.setProject(idsFrom(body(req).ids), body(req).project)));

    app.post('/saved/delete', answer((req) => library.remove(idsFrom(body(req).ids))));

    // An entry's JSON and pictures. Sandboxed: a picture opened on its own
    // (an SVG can hold a script) must not run as the lab.
    app.get('/saved/entries/:id/files/*path', answer(async (req, res) => {
        const { root, rel } = await library.fileOf(req.params.id, [].concat(req.params.path).join('/'));
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        await new Promise((resolve, reject) => res.sendFile(rel, { root, dotfiles: 'allow' }, (err) => (err && !res.headersSent ? reject(err) : resolve())));
    }));

    function zipOf(pack, { store = false } = {}) {
        // archiver is ESM-only from v8, which Node 24 can require().
        const { ZipArchive } = require('archiver');
        const archive = new ZipArchive(store ? { store: true } : { zlib: { level: 6 } });
        for (const rel of pack ? pack.files : []) archive.file(path.join(pack.dir, rel), { name: rel });
        for (const file of (pack && pack.extra) || []) archive.append(file.text, { name: file.name });
        return archive;
    }

    function sendHeaders(res, type, fileName) {
        res.setHeader('Content-Type', type);
        res.setHeader('Content-Disposition', contentDisposition(fileName));
        res.setHeader('Cache-Control', 'no-store');
    }

    function sendZip(res, archive, fileName) {
        sendHeaders(res, 'application/zip', fileName);
        archive.on('error', (err) => {
            logError('[saved] zip failed', err);
            res.destroy(err);
        });
        res.on('close', () => { if (!res.writableFinished) archive.abort(); });
        archive.pipe(res);
    }

    const downloadName = (pack) => (pack.single ? pack.files[0] : `${fileStem(pack.name)}.zip`);

    // One entry, or with ?run= one run of a batch: a zip, or a workflow's file.
    app.get('/saved/entries/:id/download', answer(async (req, res) => {
        const run = typeof req.query.run === 'string' && req.query.run ? req.query.run : null;
        const pack = await library.packageOf(req.params.id, run);
        if (!pack.files.length) throw savedError(404, 'Its files are missing from the saved folder.');
        if (pack.single) {
            sendHeaders(res, 'application/json; charset=utf-8', downloadName(pack));
            await pipeline(fs.createReadStream(path.join(pack.dir, pack.files[0])), res);
            return;
        }
        const archive = zipOf(pack);
        sendZip(res, archive, downloadName(pack));
        archive.finalize();
    }));

    // Several, each as its own download is, in one zip: once unpacked, every
    // one opens in the app. A form's post, so the browser saves it as it comes.
    app.post('/saved/download.zip', express.urlencoded({ extended: false, limit: '1mb' }), answer(async (req, res) => {
        let ids = body(req).ids;
        if (typeof ids === 'string') {
            try { ids = JSON.parse(ids); } catch { ids = null; }
        }
        const packs = (await Promise.all(idsFrom(ids).map((id) => library.packageOf(id).catch(() => null))))
            .filter((p) => p && p.files.length);
        if (!packs.length) throw savedError(404, 'Those entries are no longer there.');

        const outer = zipOf(null, { store: true });
        sendZip(res, outer, `surea11y-saved-${packs.length}.zip`);
        const taken = new Set();
        for (const pack of packs) {
            if (res.destroyed) return;
            const { name: stem, ext } = path.parse(downloadName(pack));
            let name = `${stem}${ext}`;
            for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${stem}-${n}${ext}`;
            taken.add(name.toLowerCase());
            if (pack.single) {
                outer.file(path.join(pack.dir, pack.files[0]), { name });
                continue;
            }
            // One at a time: the next is opened once this one is in.
            const inner = zipOf(pack);
            inner.on('error', (err) => outer.emit('error', err));
            const added = new Promise((resolve) => {
                const onEntry = (entry) => {
                    if (entry.name !== name) return;
                    done();
                };
                const done = () => {
                    outer.off('entry', onEntry);
                    res.off('close', done);
                    resolve();
                };
                outer.on('entry', onEntry);
                res.once('close', done);
            });
            outer.append(inner, { name });
            inner.finalize();
            await added;
        }
        outer.finalize();
    }));
}

module.exports = { registerSavedRoutes };
