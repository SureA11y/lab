// The saved tab's wiring: saving a report, a batch, one of its runs or the
// configuration, and opening what is saved in its own tab
// (docs/design/saved-library-design.md).

import {createSavedPanel, KIND_LABELS, whenOf} from './saved-panel.js';
import {askSavedDetails} from './saved-details-dialog.js';
import {createImageStore, packPayloadImages, storedReportJson} from './report-package.js';
import {MAX_REPORTS as MAX_COMPARE_REPORTS} from './report-comparison-controller.js';
import {validateReportOrThrow} from './report-data.js';
import {safeBaseName} from './a11y-ui.utils.js';
import {getActivity} from './activity.js';
import {afterPaint, runBusy} from './busy.js';
import {STATUS} from './ui-constants.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fileUrl = (entry, file) => `/saved/entries/${encodeURIComponent(entry.id)}/files/${encodeURIComponent(file)}`;

/**
 * app: accessors for what the rest of the app shares with this part
 * ($, afterConfigLoaded, buildExportPayload, cfgIO, compareTab, focusReportArea, getActiveBucket, queuePanel, resultsState, runQueueUi, setReportPayload, setStatusReport, setStatusRun, tabsmode, whenResultsComplete).
 */
export function createSavedUi(app) {
    const root = app.$('#pane-saved');
    const panel = root ? createSavedPanel({
        root,
        onOpen: (entry) => (entry.kind === 'workflow'
            ? openWorkflow(entry)
            : openResult({name: entry.name, file: entry.file, fileUrl: fileUrl(entry, entry.file)}, {project: entry.project})),
        onOpenRun: (entry, run) => openResult({name: run.name, file: run.file, fileUrl: fileUrl(entry, run.file)}, {project: entry.project}),
        onCompare: compare,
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
    };

    app.$('#keep-config-button')?.addEventListener('click', saveConfiguration);

    async function answerOf(res) {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `the server answered ${res.status}`);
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
     * was typed, saying why.
     */
    async function save({title, intro = '', values, say: tell, send}) {
        // The projects to suggest; without them the field is still there.
        await panel?.refresh();
        let warning = '';
        for (;;) {
            const details = await askSavedDetails(document, {title, intro, warning, values, projects: panel?.projects() || []});
            if (!details) return null;
            const task = getActivity().start(`Save “${details.name}”`, {quiet: true, cancellable: true});
            tell(`Saving “${details.name}”…`, STATUS.BUSY);
            try {
                const entry = await send(details, task);
                const said = `Saved “${entry.name}”. It is in the saved tab.`;
                tell(said, STATUS.OK);
                task.done(said);
                await panel?.refresh();
                return entry;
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
        const name = [payload.reportName, payload.scenarioName, payload.url].find((n) => typeof n === 'string' && n.trim()) || '';
        await runBusy(button, () => save({
            title: 'Save this report',
            intro: leftOut(payload),
            values: {name: name.trim().slice(0, 200), project: bucket.meta?.savedProject || ''},
            say: tell,
            async send(details, task) {
                task.step('Packing the report');
                await afterPaint();
                const copy = app.buildExportPayload(payload, {includedOnly: true, ignoreTagFilter: true});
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
                return answerOf(await fetch(`/saved/reports?${new URLSearchParams(details)}`, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/zip'},
                    body,
                    signal: task.signal,
                }));
            },
        }));
    }

    async function saveConfiguration() {
        const config = app.cfgIO?.buildConfigFile();
        if (!config) return;
        const name = String(config.state?.['scenario-name'] || config.url || '').trim();
        await save({
            title: 'Save this configuration',
            intro: 'The workflow, its custom steps and its batch, to load again. Passwords are never saved.',
            values: {name: name.slice(0, 200)},
            say: say.run,
            send: (details, task) => post('/saved/workflows', {...details, config}, task.signal),
        });
    }

    /** A finished batch, or with `item` one of its runs as a report. */
    async function saveFromQueue(session, item = null) {
        await save({
            title: item ? 'Save this run as a report' : 'Save this batch',
            intro: item ? '' : 'Every run with its result. Where a run has several versions, the active one.',
            values: {name: String((item ? item.name : session.name) || 'Batch').slice(0, 200)},
            say: say.queue,
            send: (details, task) => {
                task.step('Copying its results');
                return post('/saved/from-queue', {...details, sessionId: session.id, ...(item ? {itemId: item.id} : {})}, task.signal);
            },
        });
    }

    async function openResult(result, {project = ''} = {}) {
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
            app.setReportPayload(payload, {fileName: result.file, savedProject: project});
            app.tabsmode?.setActive('report');
            const message = `Opened “${result.name}” from the saved tab.`;
            app.setStatusReport(message, STATUS.OK);
            app.focusReportArea();
            await app.whenResultsComplete();
            task.done(message);
        } catch (err) {
            const message = `Could not open “${result.name}”: ${String(err?.message || err)}`;
            say.saved(message, 'error');
            task.fail(message);
        }
    }

    async function openWorkflow(entry) {
        if (document.body.classList.contains('is-running')) {
            say.saved('A run is going on in the run workflow tab. Open this workflow once it ends.', 'error');
            return;
        }
        try {
            const config = await answerOf(await fetch(fileUrl(entry, entry.configFile)));
            if (!app.cfgIO) throw new Error('the workflow editor is not ready yet');
            const problem = app.cfgIO.applyConfig(config, app.afterConfigLoaded);
            if (problem) throw new Error(problem);
            app.afterConfigLoaded();
            const notes = app.cfgIO.takeLoadNotes();
            const hidden = JSON.stringify(config).includes('Masked":true');
            app.tabsmode?.setActive('run');
            app.setStatusRun([
                `Opened “${entry.name}” from the saved tab.`,
                ...notes,
                hidden ? 'Type its hidden values again, such as passwords: they are never saved.' : '',
            ].filter(Boolean).join(' '), notes.length ? STATUS.WARNING : STATUS.OK);
        } catch (err) {
            say.saved(`Could not open “${entry.name}”: ${String(err?.message || err)}`, 'error');
        }
    }

    /**
     * Reports and batches into Compare, as a comparison of their own: a batch
     * alone as versions in its order, anything else oldest first.
     */
    async function compare(entries) {
        const chosen = entries.filter((e) => e.kind !== 'workflow').sort((a, b) => Date.parse(whenOf(a)) - Date.parse(whenOf(b)));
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
            if (left) reading.warn(`${plural(left, KIND_LABELS.workflow.toLowerCase())} left out: only reports can be compared`);
            else reading.done();
            const alone = chosen.length === 1;
            await app.runQueueUi.compareResults(results, task, {
                replaceWith: `with ${what}`,
                asVersions: alone && chosen[0].kind === 'batch',
                title: alone && chosen[0].kind === 'batch' ? chosen[0].name : '',
                describe: (count) => `${plural(count, 'report')} added from the saved tab`,
                say: say.saved,
            });
        });
    }

    return {panel, saveReport, saveFromQueue};
}
