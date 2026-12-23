// The saved section's wiring: saving a report, a batch, one of its runs, a
// comparison or the configuration, and opening what is saved in its own section
// (docs/design/saved-library-design.md).

import {comparableCount, createSavedPanel, whenOf} from './saved-panel.js';
import {askSavedDetails} from './saved-details-dialog.js';
import {pickSaved} from './saved-picker.js';
import {matchingRun} from './saved-previous.js';
import {askHowToRerun} from './saved-rerun-dialog.js';
import {createImageStore, packPayloadImages, rebaseImageRefs, storedReportJson} from './report-package.js';
import {writeComparisonZip, readManifest, buildManifest, reportFileNames, MANIFEST_FILE} from './comparison-bundle.js';
import {MAX_REPORTS as MAX_COMPARE_REPORTS} from './report-comparison-controller.js';
import {validateReportOrThrow} from './report-data.js';
import {safeBaseName} from './a11y-ui.utils.js';
import {getActivity} from './activity.js';
import {afterPaint, runBusy} from './busy.js';
import {askToConfirm} from './confirm-dialog.js';
import {STATUS} from './ui-constants.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fileUrl = (entry, file) => `/saved/entries/${encodeURIComponent(entry.id)}/files/${encodeURIComponent(file)}`;

/**
 * What of a report on screen only a new entry can keep: which scans it has and
 * what they are called. Its review and its name can be saved over.
 */
function contentMark(payload) {
    return JSON.stringify([payload.url, payload.timestamp, payload.scanGrouping || null,
        (payload.scans || []).map((s) => [s?.id, s?.label, s?.scanTags || null, s?.includedInReport !== false])]);
}

/**
 * app: accessors for what the rest of the app shares with this part
 * ($, activeProfileFilter, afterConfigLoaded, appendConfigFileEl, buildExportPayload, cfgIO, compareInput, compareTab, focusReportArea, getActiveBucket, queuePanel, resultsFileInput, resultsState, runQueueUi, setReportPayload, setStatusReport, setStatusRun, stagedReportFiles, tabsmode, whenResultsComplete).
 */
export function createSavedUi(app) {
    const root = app.$('#pane-saved');
    const panel = root ? createSavedPanel({
        root,
        onOpen(entry) {
            if (entry.kind === 'workflow') return openWorkflow(entry);
            if (entry.kind === 'comparison') return openComparison(entry);
            return openResult({name: entry.name, file: entry.file, fileUrl: fileUrl(entry, entry.file)}, {entry});
        },
        onOpenRun: (entry, run) => openResult({name: run.name, file: run.file, fileUrl: fileUrl(entry, run.file)}, {ref: `${entry.id}:${run.id}`}),
        onCompare: compare,
        onRerun: rerun,
        onComparePrevious: (entry, previous, run) => comparePrevious({
            previous,
            run,
            name: entry.name,
            say: say.saved,
            read: async () => run ? savedRun(entry, run) : (await resultsOf(entry))[0],
        }),
        onChange() {
            app.queuePanel?.redraw();
            document.dispatchEvent(new CustomEvent('a11ylab:savedchange'));
        },
        onSaveRun: (entry, run) => save({
            title: 'Save this run as a report',
            values: {name: run.name, project: entry.project},
            say: say.saved,
            send: (details) => post(`/saved/entries/${encodeURIComponent(entry.id)}/runs/${encodeURIComponent(run.id)}/save`, details),
        }),
        maxCompare: MAX_COMPARE_REPORTS,
    }) : null;

    const say = {
        saved: (message, tone) => panel?.setStatus(message, tone),
        queue: (message, tone) => app.queuePanel?.setStatus(message, tone),
        run: (message, tone) => app.setStatusRun(message, tone),
        report: (message, tone) => app.setStatusReport(message, tone),
        compare: (message, tone) => app.compareTab.setCompareStatus(message, tone),
    };

    // The saved entry the workflow in the editor came from, until another
    // replaces it: { id, kind, name, project, content }.
    let formOrigin = null;
    const originEl = app.$('#config-origin');

    function setFormOrigin(entry) {
        formOrigin = entry ? {id: entry.id, kind: entry.kind, name: entry.name, project: entry.project, content: entry.content || 1} : null;
        if (!originEl) return;
        originEl.textContent = formOrigin ? `From “${formOrigin.name}”, in the saved section.` : '';
        originEl.hidden = !formOrigin;
    }

    app.$('#keep-config-button')?.addEventListener('click', saveConfiguration);

    async function answerOf(res) {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw Object.assign(new Error(data.error || `the server answered ${res.status}`), {status: res.status});
        return data;
    }

    async function post(url, body, signal = null) {
        return answerOf(await fetch(url, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body),
            signal,
        }));
    }

    /**
     * Asks an entry's details and saves it with `send(details, task)`, shown
     * in the activity panel as it goes. One that fails asks again with what
     * was typed, saying why. `over`, `{ name, send }`, offers to save over the
     * entry it came from. Resolves with `{ entry, over }`, or null.
     */
    async function save({title, intro = '', values, say: tell, send, over = null}) {
        // The projects to suggest; without them the field is still there.
        await panel?.refresh();
        let warning = '';
        for (;;) {
            const details = await askSavedDetails(document, {title, intro, warning, values, over: over?.name || '', projects: panel?.projects() || []});
            if (!details) return null;
            const task = getActivity().start(`Save “${details.name}”`, {quiet: true, cancellable: true});
            tell(`Saving “${details.name}”…`, STATUS.BUSY);
            try {
                const entry = await (details.over ? over.send : send)(details, task);
                const said = details.over ? `Saved over “${entry.name}”.` : `Saved “${entry.name}”. It is in the saved section.`;
                tell(said, STATUS.OK);
                task.done(said);
                await panel?.refresh();
                return {entry, over: !!details.over};
            } catch (err) {
                if (task.signal?.aborted) {
                    tell('Not saved: cancelled.');
                    return null;
                }
                const message = `Not saved: ${String(err?.message || err).replace(/^Not saved: /, '')}`;
                tell(message, STATUS.ERROR);
                task.fail(message);
                values = details;
                warning = message;
                // Changed or deleted elsewhere since it was opened.
                if (details.over && (err.status === 409 || err.status === 404)) {
                    over = null;
                    warning = `${message} Save it as a new entry.`;
                }
            }
        }
    }

    /** What a save of this report leaves out, said before it is made. */
    function leftOut(payload) {
        const parts = [];
        const excluded = (payload.scans || []).filter((s) => s?.includedInReport === false).length;
        if (excluded) parts.push(`${plural(excluded, 'scan')} left out of the report ${excluded === 1 ? 'is' : 'are'} not saved.`);
        if (app.activeProfileFilter?.off?.size) parts.push('Only the profiles shown are saved.');
        return parts.join(' ');
    }

    /** The report on screen, with its review, its pictures and its configuration. */
    async function saveReport(button) {
        const bucket = app.getActiveBucket();
        const payload = bucket?.payload;
        if (!payload) return;
        const tell = app.resultsState.activeMode === 'report' ? say.report : say.run;
        const from = bucket.meta?.saved;
        // Read again: its name or project may have changed in the section.
        if (from) await panel?.refresh();
        const known = from ? panel?.entry(from.id) : null;
        const lost = leftOut(payload);
        const changed = !!known && contentMark(payload) !== from.mark;
        const canSaveOver = !!known && !changed && !lost;
        const renamed = !known || payload.reportName !== from.reportName;
        const name = renamed ? [payload.reportName, payload.scenarioName, payload.url].find((n) => typeof n === 'string' && n.trim()) || '' : known.name;
        const saved = await runBusy(button, () => save({
            title: 'Save this report',
            intro: [lost, changed ? 'Its scans or its details were changed, so it is saved as a new entry.' : ''].filter(Boolean).join(' '),
            values: {name: name.trim().slice(0, 200), project: known?.project || bucket.meta?.savedFrom?.project || '', note: known?.note || ''},
            over: canSaveOver ? {
                name: known.name,
                send: ({name: called, project, note}, task) => post(`/saved/entries/${encodeURIComponent(from.id)}/review`, {
                    name: called, project, note, content: from.content, review: payload.conformanceReview || null,
                }, task.signal),
            } : null,
            say: tell,
            async send(details, task) {
                task.step('Packing the report');
                await afterPaint();
                const copy = app.buildExportPayload(payload, {includedOnly: true, ignoreTagFilter: true, everyContext: true});
                copy.reportName = details.name;
                if (payload.cancelled === true) copy.cancelled = true;
                const zip = new globalThis.JSZip();
                const packing = task.step('Adding its pictures');
                const {missing} = await packPayloadImages(copy, createImageStore(zip), {onProgress: (done) => packing.update(plural(done, 'picture'))});
                if (missing.length) packing.warn(`${plural(missing.length, 'picture')} could not be had`);
                task.throwIfCancelled();
                zip.file(`${safeBaseName(details.name)}.a11y-report.json`, storedReportJson(copy));
                task.step('Sending it');
                const body = await zip.generateAsync({type: 'blob', compression: 'DEFLATE', compressionOptions: {level: 6}});
                task.throwIfCancelled();
                return answerOf(await fetch(`/saved/reports?${new URLSearchParams({name: details.name, project: details.project, note: details.note, origin: known?.origin || bucket.meta?.savedFrom?.id || ''})}`, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/zip'},
                    body,
                    signal: task.signal,
                }));
            },
        }));
        // What is on screen is that entry now, unless some of it was left out.
        if (saved && !lost && bucket.payload === payload) rememberEntry(bucket, saved.entry);
    }

    function rememberEntry(bucket, entry) {
        bucket.meta = {...bucket.meta, saved: {
            id: entry.id, content: entry.content || 1, reportName: bucket.payload.reportName, mark: contentMark(bucket.payload),
        }};
    }

    async function saveConfiguration() {
        const config = app.cfgIO?.buildConfigFile();
        if (!config) return;
        const from = formOrigin;
        if (from) await panel?.refresh();
        const known = from ? panel?.entry(from.id) : null;
        const over = known && known.kind === 'workflow' ? known : null;
        const name = over ? over.name : String(config.state?.['scenario-name'] || config.url || '').trim();
        const saved = await save({
            title: 'Save this configuration',
            intro: 'The workflow, its custom steps and its batch, to load again. Passwords are never saved.',
            values: {name: name.slice(0, 200), project: known?.project || '', note: over?.note || ''},
            say: say.run,
            over: over ? {
                name: over.name,
                send: (details, task) => post(`/saved/entries/${encodeURIComponent(over.id)}/workflow`, {...details, config, content: from.content}, task.signal),
            } : null,
            send: (details, task) => post('/saved/workflows', {...details, config}, task.signal),
        });
        // Unless another workflow was opened meanwhile.
        if (saved && formOrigin === from) setFormOrigin(saved.entry);
    }

    /** A finished batch, or with `item` one of its runs as a report. */
    async function saveFromQueue(session, item = null) {
        await save({
            title: item ? 'Save this run as a report' : 'Save this batch',
            intro: item ? '' : 'Every run with its result. Where a run has several versions, the active one.',
            values: {name: String((item ? item.name : session.name) || 'Batch').slice(0, 200), project: session.origin?.project || ''},
            say: say.queue,
            send: (details, task) => {
                task.step('Copying its results');
                return post('/saved/from-queue', {...details, sessionId: session.id, ...(item ? {itemId: item.id} : {})}, task.signal);
            },
        });
    }

    // The saved comparison on screen: { id, content, title, files }, `files`
    // naming each report it holds. None of them loaded, it is no longer that one.
    let comparisonFrom = null;
    // The project reports sent to Compare are of, to suggest when they are saved.
    const projectOf = new WeakMap();

    const comparisonEntry = (entry, title, reports) => ({id: entry.id, content: entry.content || 1, title, files: new Map(reports)});

    async function saveComparison(button) {
        const {comparisonController: controller, resolvedComparisonTitle} = app.compareTab;
        const snapshot = controller.snapshot();
        const loaded = snapshot.reports.map((r) => r.report);
        const from = comparisonFrom && loaded.some((r) => comparisonFrom.files.has(r)) ? comparisonFrom : null;
        if (from) await panel?.refresh();
        const known = from ? panel?.entry(from.id) : null;
        const same = !!known && loaded.length === from.files.size && loaded.every((r) => from.files.has(r));
        const title = snapshot.document.title;
        const name = known && title === from.title ? known.name : title || resolvedComparisonTitle();
        const projects = new Set(loaded.map((r) => projectOf.get(r) || ''));
        const saved = await runBusy(button, () => save({
            title: 'Save this comparison',
            intro: ['With a copy of its reports.', known && !same ? 'Its reports were changed, so it is saved as a new entry.' : ''].filter(Boolean).join(' '),
            values: {
                name: name.trim().slice(0, 200),
                project: known?.project || (projects.size === 1 ? [...projects][0] : ''),
                note: known ? known.note : snapshot.document.note.trim().slice(0, 1000),
            },
            over: same ? {
                name: known.name,
                send: ({over, ...details}, task) => post(`/saved/entries/${encodeURIComponent(known.id)}/comparison`, {
                    ...details, content: from.content, comparison: buildManifest(snapshot, loaded.map((r) => from.files.get(r))),
                }, task.signal),
            } : null,
            say: say.compare,
            async send({name: called, project, note}, task) {
                const packing = task.step('Packing its reports');
                const body = await writeComparisonZip(globalThis.JSZip, {
                    snapshot,
                    async onReport(index, report) {
                        packing.update(`${index + 1} of ${snapshot.reports.length}: ${report}`);
                        await afterPaint();
                        task.throwIfCancelled();
                    },
                });
                task.throwIfCancelled();
                task.step('Sending it');
                return answerOf(await fetch(`/saved/comparisons?${new URLSearchParams({name: called, project, note})}`, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/zip'},
                    body,
                    signal: task.signal,
                }));
            },
        }));
        if (!saved) return;
        const files = saved.over ? from.files : reportFileNames(snapshot.reports.map((r) => r.name)).map((file, i) => [loaded[i], file]);
        comparisonFrom = comparisonEntry(saved.entry, title, files);
    }

    /** Opens a saved comparison in Compare, asking first when reports are loaded there. */
    async function openComparison(entry, {say: tell = say.saved} = {}) {
        if (app.compareTab.refuseWhileCompareLoads((message) => tell(message, 'error'))) return;
        await app.compareTab.runCompareLoad(`Open “${entry.name}”`, async (task) => {
            const base = `/saved/entries/${encodeURIComponent(entry.id)}/files/`;
            try {
                task.step('Reading the comparison');
                const manifest = readManifest(await answerOf(await fetch(`${base}${MANIFEST_FILE}`)));
                const read = new Map();
                const reports = manifest.reports.map(({file, name}) => ({
                    file,
                    name: name || file.replace(/^reports\//, ''),
                    async read() {
                        const res = await fetch(base + file.split('/').map(encodeURIComponent).join('/'));
                        if (!res.ok) return answerOf(res);
                        const json = JSON.parse(rebaseImageRefs(await res.text(), base));
                        read.set(json, file);
                        return json;
                    },
                }));
                const opened = await app.compareTab.restoreComparison({...manifest, reports}, task, {what: `“${entry.name}”`, name: `“${entry.name}”, in the saved section`});
                if (!opened) {
                    tell(`“${entry.name}” was not opened.`);
                    return;
                }
                comparisonFrom = comparisonEntry(entry, manifest.document.title, read);
                app.tabsmode?.setActive('compare');
                app.$('#mode-compare')?.focus();
            } catch (err) {
                const message = `Could not open “${entry.name}”: ${String(err?.message || err)}`;
                tell(message, 'error');
                task.fail(message);
            }
        });
    }

    /** Opens a result in open report; with `entry`, as that entry, to save over later. */
    async function openResult(result, {entry = null, ref = entry?.id, say: tell = say.saved} = {}) {
        const task = getActivity().start(`Open “${result.name}”`, {quiet: true});
        try {
            task.step('Reading the report');
            const payload = await app.runQueueUi.fetchQueuedResult(result);
            await afterPaint();
            validateReportOrThrow(payload, result.file);
            // It goes by the name it has here, which may have changed since.
            payload.reportName = result.name;
            task.step('Drawing the report');
            await afterPaint();
            app.setReportPayload(payload, {fileName: result.file, savedRef: ref});
            app.tabsmode?.setActive('report');
            const message = `Opened “${result.name}” from the saved section.`;
            app.setStatusReport(message, STATUS.OK);
            app.focusReportArea();
            await app.whenResultsComplete();
            const bucket = app.resultsState.report;
            if (entry && bucket.payload?.reportName === result.name) rememberEntry(bucket, entry);
            task.done(message);
        } catch (err) {
            const message = `Could not open “${result.name}”: ${String(err?.message || err)}`;
            tell(message, 'error');
            task.fail(message);
        }
    }

    /**
     * Where a link of the chat leads: an entry's row, or a finding of a report
     * or a run ("id:2"), opened in open report. `show(finding)` goes to it.
     * Resolves with what to say when it cannot.
     */
    async function goTo(ref, finding, show) {
        const [id, number] = ref.split(':');
        await panel?.refresh();
        const entry = panel?.entry(id);
        if (!entry) return 'That entry is no longer saved.';
        if (!finding || entry.kind === 'comparison') {
            app.tabsmode?.setActive('saved');
            panel.reveal(id);
            return '';
        }
        const bucket = app.resultsState.report;
        if (bucket.payload && bucket.meta?.savedRef !== ref) {
            const ok = await askToConfirm(document, {
                title: `Open “${entry.name}”?`,
                text: 'It takes the place of the report in open report. What you changed there and did not save is lost.',
                confirmLabel: 'Open it', cancelLabel: 'Stay here',
            });
            if (!ok) return '';
        }
        if (!bucket.payload || bucket.meta?.savedRef !== ref) {
            const [result] = number ? (await resultsOf(entry)).filter((r) => r.id === Number(number)) : await resultsOf(entry);
            if (!result) return 'That run has no result.';
            await openResult(result, {entry: entry.kind === 'report' ? entry : null, ref});
            if (app.resultsState.report.meta?.savedRef !== ref) return `“${entry.name}” could not be opened.`;
        } else app.tabsmode?.setActive('report');
        await app.whenResultsComplete();
        return await show(finding) ? '' : 'This finding is not shown in the report now.';
    }

    /** An entry's workflow in the editor: a workflow's own, or the one a result ran. */
    async function openWorkflow(entry, {say: tell = say.saved} = {}) {
        if (document.body.classList.contains('is-running')) {
            tell('A run is going on in the run workflow section. Open this workflow once it ends.', 'error');
            return;
        }
        try {
            const config = await answerOf(await fetch(fileUrl(entry, entry.configFile)));
            if (!app.cfgIO) throw new Error('the workflow editor is not ready yet');
            const problem = app.cfgIO.applyConfig(config, app.afterConfigLoaded);
            if (problem) throw new Error(problem);
            app.afterConfigLoaded();
            // What a workflow run from the command line set and the form has no place for.
            const unplaced = globalThis.A11Y_RUN_SPEC.uiConfigFromRunSpec(config.runSpec, {viewportPresets: globalThis.A11Y_SCAN_INPUTS.VIEWPORT_PRESETS}).notes;
            const notes = [...app.cfgIO.takeLoadNotes(), ...unplaced];
            setFormOrigin(entry);
            const hidden = JSON.stringify(config).includes('Masked":true');
            app.tabsmode?.setActive('run');
            app.setStatusRun([
                entry.kind === 'workflow' ? `Opened “${entry.name}” from the saved section.`
                    : `Loaded the workflow of “${entry.name}”. Change what you need, then press Run.`,
                ...notes,
                hidden ? 'Type its hidden values again, such as passwords: they are never saved.' : '',
            ].filter(Boolean).join(' '), notes.length ? STATUS.WARNING : STATUS.OK);
            app.$('#mode-run')?.focus();
        } catch (err) {
            tell(`Could not open “${entry.name}”: ${String(err?.message || err)}`, 'error');
        }
    }

    /**
     * Reports and batches into Compare, as a comparison of their own: a batch
     * alone as versions in its order, anything else oldest first.
     */
    async function compare(entries) {
        const chosen = entries.filter((e) => comparableCount(e)).sort((a, b) => Date.parse(whenOf(a)) - Date.parse(whenOf(b)));
        if (!chosen.length || !app.compareTab.comparisonController) return;
        if (app.compareTab.refuseWhileCompareLoads((message) => say.saved(message, 'error'))) return;
        const left = entries.length - chosen.length;
        const what = chosen.length === 1 ? `“${chosen[0].name}”` : plural(chosen.length, 'saved entry', 'saved entries');
        await app.compareTab.runCompareLoad(`Send ${what} to Compare`, async (task) => {
            const reading = task.step('Reading what is saved');
            const results = [];
            for (const entry of chosen) {
                if (entry.kind === 'report') {
                    results.push({name: entry.name, file: entry.file, fileUrl: fileUrl(entry, entry.file)});
                    continue;
                }
                const {runs} = await answerOf(await fetch(`/saved/entries/${encodeURIComponent(entry.id)}/runs`));
                for (const run of runs) if (run.file) results.push({name: run.name, file: run.file, fileUrl: fileUrl(entry, run.file)});
            }
            if (left) reading.warn(`${plural(left, 'entry', 'entries')} left out: only reports and batches can be sent to Compare`);
            else reading.done();
            const alone = chosen.length === 1;
            await app.runQueueUi.compareResults(results, task, {
                replaceWith: `with ${what}`,
                asVersions: alone && chosen[0].kind === 'batch',
                title: alone && chosen[0].kind === 'batch' ? chosen[0].name : '',
                describe: (count) => `${plural(count, 'report')} added from the saved section`,
                say: say.saved,
            });
            const projects = new Set(chosen.map((e) => e.project));
            if (projects.size === 1) for (const {report} of app.compareTab.comparisonController.snapshot().reports) projectOf.set(report, chosen[0].project);
        });
    }

    const savedRun = (entry, run) => ({id: run.id, name: run.name, url: run.url, file: run.file, fileUrl: fileUrl(entry, run.file)});

    /** An entry's results, as compareResults takes them; one on its own goes by the entry's name. */
    async function resultsOf(entry) {
        if (entry.kind === 'report') return [{name: entry.name, label: entry.name, file: entry.file, fileUrl: fileUrl(entry, entry.file)}];
        const {runs} = await answerOf(await fetch(`/saved/entries/${encodeURIComponent(entry.id)}/runs`));
        const able = runs.filter((r) => r.file).map((r) => savedRun(entry, r));
        return able.length === 1 ? [{...able[0], label: entry.name}] : able;
    }

    /**
     * A result against the saved one before it, as runs over time. `run`: the
     * one of a batch of several, matched with the same one of `previous`.
     */
    async function comparePrevious({previous, run = null, name, read, say: tell}) {
        if (!previous || !app.compareTab.comparisonController) return;
        if (app.compareTab.refuseWhileCompareLoads((message) => tell(message, 'error'))) return;
        await app.compareTab.runCompareLoad(`Compare “${run ? run.name : name}” with the previous`, async (task) => {
            const reading = task.step('Finding both results');
            const [after, all] = await Promise.all([read(), resultsOf(previous)]);
            const before = run ? matchingRun(run, all) : all[0];
            if (!before) {
                const message = `“${previous.name}” has no result of “${run ? run.name : name}” to compare with.`;
                tell(message, 'error');
                task.fail(message);
                return;
            }
            reading.done();
            const labels = run && previous.name !== name ? {before: `${run.name}, ${previous.name}`, after: `${run.name}, ${name}`} : {};
            await app.runQueueUi.compareResults([{...before, label: labels.before || before.label}, {...after, label: labels.after || after.label}], task, {
                replaceWith: 'with these two results',
                overTime: true,
                describe: () => `“${run ? run.name : name}” and the result before it, from “${previous.name}”`,
                say: tell,
            });
            if (previous.project) for (const {report} of app.compareTab.comparisonController.snapshot().reports) projectOf.set(report, previous.project);
        });
    }

    /** A batch of the queue as an entry, to find the saved result before it. */
    function previousOfBatch(session) {
        if (!session.origin) return null;
        return panel?.previousOf({
            kind: 'batch', origin: session.origin.id, ranAt: session.startedAt, workflow: session.name || '', summary: {runs: session.counts?.total || 0},
        }) || null;
    }

    function compareBatchWithPrevious(session, item) {
        const several = session.counts?.total > 1;
        return comparePrevious({
            previous: previousOfBatch(session),
            run: several ? item : null,
            name: session.name || item.name,
            say: say.queue,
            read: async () => ({name: item.name, file: item.file, fileUrl: item.fileUrl}),
        });
    }

    /* ---------- From saved: what a loader takes from the disk ---------- */

    const request = async (url) => answerOf(await fetch(url));

    async function fileFrom(url, name) {
        const res = await fetch(url);
        if (!res.ok) return answerOf(res);
        const blob = await res.blob();
        return new File([blob], name, {type: blob.type});
    }

    /** Gives a loader's own file field the files, as picking them there does. */
    function hand(input, files) {
        const held = new DataTransfer();
        for (const file of files) held.items.add(file);
        input.files = held.files;
        input.dispatchEvent(new Event('change', {bubbles: true}));
    }

    const pickWorkflow = async (title, submitLabel) => (await pickSaved(document, {
        title, submitLabel, request, fits: (e) => !!e.configFile, nothing: 'No saved entry has a workflow yet.',
    }))?.[0]?.entry;

    async function loadWorkflow() {
        const entry = await pickWorkflow('Load a workflow from saved', 'Load');
        if (entry) await openWorkflow(entry, {say: say.run});
    }

    async function appendWorkflow() {
        const entry = await pickWorkflow('Append a workflow from saved', 'Append');
        if (!entry) return;
        try {
            hand(app.appendConfigFileEl, [await fileFrom(fileUrl(entry, entry.configFile), `${safeBaseName(entry.name)}.a11y-config.json`)]);
        } catch (err) {
            say.run(`Could not append “${entry.name}”: ${String(err?.message || err)}`, STATUS.ERROR);
        }
    }

    async function loadReports({button, input, title, whole, alone = false, tell}) {
        const picks = await pickSaved(document, {
            title, request, multiple: true, runs: true, whole,
            fits: (e) => comparableCount(e) > 0 || (whole && e.kind === 'comparison'),
            check: (picked) => (picked.length > 1 && picked.some((p) => p.entry.kind === 'comparison')
                ? 'A saved comparison replaces what is loaded: select it on its own.' : null),
            nothing: 'No reports or batches are saved yet.',
        });
        if (!picks) return;
        if (picks[0].entry.kind === 'comparison') {
            await openComparison(picks[0].entry, {say: tell});
            return;
        }
        // A batch picked whole has its runs already.
        const batches = new Set(picks.filter((p) => !p.run).map((p) => p.entry.id));
        const chosen = picks.filter((p) => !p.run || !batches.has(p.entry.id));
        // One on its own opens as that entry, to save over later.
        const [only] = chosen;
        if (alone && chosen.length === 1 && !app.stagedReportFiles.length) {
            await runBusy(button, () => (only.run
                ? openResult({name: only.run.name, file: only.run.file, fileUrl: fileUrl(only.entry, only.run.file)}, {say: tell})
                : openResult({name: only.entry.name, file: only.entry.file, fileUrl: fileUrl(only.entry, only.entry.file)}, {entry: only.entry, say: tell})));
            return;
        }
        await runBusy(button, async () => {
            tell(`Reading ${plural(chosen.length, 'saved entry', 'saved entries')}…`, STATUS.BUSY);
            try {
                const files = [];
                for (const {entry, run} of chosen) {
                    const url = `/saved/entries/${encodeURIComponent(entry.id)}/download${run ? `?run=${encodeURIComponent(run.id)}` : ''}`;
                    files.push(await fileFrom(url, `${safeBaseName(run ? run.name : entry.name)}.zip`));
                }
                hand(input, files);
            } catch (err) {
                tell(`Could not load from saved: ${String(err?.message || err)}`, STATUS.ERROR);
            }
        });
    }

    app.$('#results-saved-btn')?.addEventListener('click', (event) => loadReports({
        button: event.currentTarget, input: app.resultsFileInput, title: 'Add reports from saved', whole: false, alone: true, tell: say.report,
    }));
    app.$('#compare-saved')?.addEventListener('click', (event) => {
        const tell = app.compareTab.setCompareStatus;
        if (app.compareTab.refuseWhileCompareLoads(tell)) return;
        loadReports({button: event.currentTarget, input: app.compareInput, title: 'Compare reports from saved', whole: true, tell});
    });

    /** A saved report with a review, as the file its loader reads; null when none is picked. */
    async function pickReviewedReport() {
        const entry = (await pickSaved(document, {
            title: 'Copy the review of a saved report', submitLabel: 'Copy its review', request,
            fits: (e) => e.kind === 'report' && e.summary?.reviewed, nothing: 'No saved report has a review yet.',
        }))?.[0]?.entry;
        return entry ? fileFrom(fileUrl(entry, entry.file), entry.file) : null;
    }

    /** Runs an entry's workflow in the queue, or opens it to edit first. */
    async function rerun(entry) {
        const how = await askHowToRerun(document, {
            entry,
            blocked: app.runQueueUi.queueBusy ? 'A batch is running in the queue. Wait for it to finish, or edit the workflow meanwhile.' : null,
        });
        if (how === 'edit') await openWorkflow(entry);
        if (how !== 'run') return;
        const url = `/saved/entries/${encodeURIComponent(entry.id)}`;
        const task = getActivity().start(`Run “${entry.name}”`, {quiet: true});
        try {
            const typed = await app.queuePanel.gatherValues(`${url}/masked-fields`, task, {action: 'Run'});
            if (!typed) {
                task.done('Not run: its passwords were not typed.');
                return;
            }
            task.step('Adding it to the queue');
            const {runs, withoutWorkflow} = await post(`${url}/rerun`, typed);
            await app.queuePanel.refresh();
            app.tabsmode?.setActive('queue');
            app.$('#mode-queue')?.focus();
            const message = `Queued “${entry.name}”: ${plural(runs, 'run')}.${withoutWorkflow ? ` ${plural(withoutWorkflow, 'run')} left out: no workflow was kept.` : ''}`;
            say.queue(message, 'ok');
            task.done(message);
        } catch (err) {
            const message = `Could not run “${entry.name}”: ${String(err?.message || err)}`;
            say.saved(message, 'error');
            task.fail(message);
        }
    }

    return {
        panel,
        goTo,
        saveReport,
        saveComparison,
        saveFromQueue,
        previousOfBatch,
        compareBatchWithPrevious,
        loadWorkflow,
        appendWorkflow,
        pickReviewedReport,
        get formOrigin() { return formOrigin && {id: formOrigin.id, name: formOrigin.name, project: formOrigin.project}; },
        /** Another workflow is in the editor: it came from no entry. */
        formReplaced: () => setFormOrigin(null),
    };
}
