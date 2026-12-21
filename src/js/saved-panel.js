'use strict';

/**
 * The saved section (docs/design/saved-library-design.md §4): what the library
 * keeps, as one table to search, filter and sort, with actions on each entry
 * and on the ones selected. A batch is one row, marked as such, that opens
 * into its runs. The page's part in opening, comparing and saving comes in
 * through the `on...` callbacks (saved-ui.js).
 */

import {comparePreviousButton, el, formatWhen, iconAction, icon} from './run-queue-panel.js';
import {resultGlyphEl} from './result-glyph.js';
import {previousFinder, matchingRun} from './saved-previous.js';
import {setBusy} from './busy.js';
import {askToConfirm} from './confirm-dialog.js';
import {askSavedDetails} from './saved-details-dialog.js';
import {COMPARISON_CONTEXTS} from './report-comparison-controller.js';

export const KIND_LABELS = {report: 'Report', batch: 'Batch', workflow: 'Workflow', comparison: 'Comparison'};
const KIND_ICONS = {report: 'open', batch: 'batch', workflow: 'workflow', comparison: 'compare'};
const RUNS_SHOWN = 100;
// As many as the server takes (server-side/agent/saved-tools.js).
const MAX_ASKED = 50;
const NO_WORKFLOW = 'It kept no configuration, so there is no workflow to run again.';
const DAY_MS = 24 * 3600000;

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export function formatBytes(bytes) {
    if (!Number.isFinite(bytes)) return '';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    const mb = bytes / (1024 * 1024);
    return mb < 1024 ? `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB` : `${(mb / 1024).toFixed(1)} GB`;
}

/** When an entry's results are from; a workflow has none, so when it was saved. */
export const whenOf = (entry) => entry.ranAt || entry.savedAt;

const failuresOf = (entry) => entry.summary?.findings?.fail ?? -1;

const SORTS = {
    saved: (a, b) => (Date.parse(b.savedAt) || 0) - (Date.parse(a.savedAt) || 0),
    ran: (a, b) => (Date.parse(whenOf(b)) || 0) - (Date.parse(whenOf(a)) || 0),
    name: (a, b) => a.name.localeCompare(b.name, undefined, {numeric: true, sensitivity: 'base'}),
    failures: (a, b) => failuresOf(b) - failuresOf(a),
    size: (a, b) => (b.bytes || 0) - (a.bytes || 0),
};

/**
 * The entries to show, in order. `matches`: the ids a search found, or null
 * for no search. `project`: '' for any, 'none' for those without one, or
 * 'is:<name>'.
 */
export function shownEntries(entries, {matches = null, kind = '', project = '', days = 0, sort = 'saved', now = Date.now()} = {}) {
    return entries
        .filter((e) => (!matches || matches.has(e.id))
            && (!kind || e.kind === kind)
            && (!project || (project === 'none' ? !e.project : `is:${e.project}` === project))
            && (!days || now - Date.parse(whenOf(e)) <= days * DAY_MS))
        .sort((a, b) => (SORTS[sort] || SORTS.saved)(a, b) || SORTS.saved(a, b));
}

/** How many reports an entry sends to Compare. */
export function comparableCount(entry) {
    if (entry.kind === 'report') return 1;
    return entry.kind === 'batch' ? (entry.summary?.runs || 0) : 0;
}

/** Why a selection cannot go to Compare, or null when it can. */
export function compareProblem(entries, max) {
    const count = entries.reduce((sum, e) => sum + comparableCount(e), 0);
    if (!count) return 'Only reports and batches can be compared: none is selected.';
    if (count > max) return `The selection holds ${count} reports, and Compare takes ${max} at most. Select fewer.`;
    return null;
}

function aboutLine(entry) {
    const s = entry.summary || {};
    if (entry.kind === 'workflow') {
        return [plural(s.steps || 0, 'step'), s.rows ? `batch of ${plural(s.rows, 'row')}` : '', s.url || ''].filter(Boolean).join(' · ');
    }
    if (entry.kind === 'comparison') {
        return [plural(s.reports || 0, 'report'), COMPARISON_CONTEXTS.find((c) => c.id === s.context)?.label.toLowerCase() || ''].filter(Boolean).join(' · ');
    }
    if (entry.kind === 'batch') {
        return s.withoutResult ? `${plural(s.withoutResult, 'more run')} ended with no result` : '';
    }
    return [s.pages ? plural(s.pages, 'page') : '', s.cancelled ? 'the run was cancelled' : ''].filter(Boolean).join(' · ');
}

function countCell(doc, value, outcome = null) {
    if (!Number.isFinite(value)) return el(doc, 'td', {className: 'queue-num'}, el(doc, 'span', {'aria-hidden': 'true', className: 'saved-none', text: '–'}));
    return el(doc, 'td', {className: `queue-num${outcome ? ` queue-${outcome}` : ''}`}, [
        value.toLocaleString('en-US'),
        outcome ? (value > 0 ? resultGlyphEl(outcome, {size: 'sm', doc}) : el(doc, 'span', {className: 'queue-glyph-slot', 'aria-hidden': 'true'})) : null,
    ]);
}

const downloadUrl = (id, run = null) => `/saved/entries/${encodeURIComponent(id)}/download${run ? `?run=${encodeURIComponent(run)}` : ''}`;

/**
 * @param {object} opts
 * @param {HTMLElement} opts.root  #pane-saved, holding the controls index.html gives it.
 * @param {(entry) => Promise} opts.onOpen  Opens a report or a workflow in its section.
 * @param {(entry, run) => Promise} opts.onOpenRun
 * @param {(entries) => Promise} opts.onCompare
 * @param {(entry) => Promise} opts.onRerun  Asks and runs an entry's workflow again.
 * @param {(entry, previous, run) => Promise} opts.onComparePrevious  A result against the one before it; `run`, one of a batch's.
 * @param {() => void} opts.onChange  The entries changed.
 * @param {(entry, run) => Promise} opts.onSaveRun  Asks and saves a batch's run on its own.
 */
export function createSavedPanel({
    root,
    onOpen = async () => {},
    onOpenRun = async () => {},
    onCompare = async () => {},
    onSaveRun = async () => {},
    onRerun = async () => {},
    onComparePrevious = async () => {},
    onChange = () => {},
    maxCompare = 24,
    fetchImpl = (...args) => fetch(...args),
    searchDelayMs = 200,
} = {}) {
    const doc = root.ownerDocument;
    const $ = (id) => root.querySelector(`#${id}`);
    const listEl = $('saved-list');
    const statusEl = $('saved-status');
    const searchEl = $('saved-search');
    const kindEl = $('saved-kind');
    const projectEl = $('saved-project');
    const daysEl = $('saved-days');
    const sortEl = $('saved-sort');
    const countEl = $('saved-count');
    const bulkEl = $('saved-bulk');
    const folderEl = $('saved-folder');
    const filtersEl = $('saved-filters');

    let state = null;
    let matches = null;
    let searchTimer = null;
    let searchSeq = 0;
    let refreshing = null;
    // Why Compare cannot take reports now (it is loading some), or null.
    let compareBlocked = null;
    const selected = new Set();
    const expanded = new Set();
    const runs = new Map(); // batch id -> { items, shown, error }
    let onAsk = () => {};
    // Actions under way, by focus key: marked again after a redraw.
    const busyKeys = new Set();

    function setStatus(message, tone = '') {
        statusEl.textContent = message;
        statusEl.className = tone ? `status ${tone}` : 'status';
    }

    async function request(url, body) {
        const res = await fetchImpl(url, body === undefined ? {method: 'GET'} : {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `the server answered ${res.status}`);
        return data;
    }

    const entries = () => state?.entries || [];
    const byId = (id) => entries().find((e) => e.id === id);

    // The search for the result before another, made again when the list is.
    let finder = {of: null, find: null};
    function previousOf(result) {
        if (finder.of !== state) finder = {of: state, find: previousFinder(entries())};
        return finder.find(result);
    }
    const projects = () => [...new Set(entries().map((e) => e.project).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, undefined, {numeric: true, sensitivity: 'base'}));

    const shown = () => shownEntries(entries(), {
        matches,
        kind: kindEl.value,
        project: projectEl.value,
        days: Number(daysEl.value) || 0,
        sort: sortEl.value,
    });
    const isFiltered = () => !!(matches || kindEl.value || projectEl.value || Number(daysEl.value));
    const selection = () => shown().filter((e) => selected.has(e.id));

    /* ---------- Drawing ---------- */

    function kindTag(entry) {
        return el(doc, 'span', {className: `saved-kind saved-kind--${entry.kind}`}, [
            icon(doc, KIND_ICONS[entry.kind]),
            entry.kind === 'batch' ? `${KIND_LABELS.batch} · ${plural(entry.summary?.runs || 0, 'run')}` : KIND_LABELS[entry.kind],
        ]);
    }

    const action = (verb, iconName, entry, name, extra = {}) => iconAction(doc, 'button', verb, iconName, entry.name, {
        type: 'button',
        'data-saved-action': name,
        'data-id': entry.id,
        'data-focus-key': `${name}:${entry.id}`,
        ...extra,
    });
    const slot = () => el(doc, 'span', {className: 'queue-icon-slot', 'aria-hidden': 'true'});

    // Each action keeps its place, so a column of them lines up.
    function entryActions(entry) {
        const sent = comparableCount(entry) > 0 || entry.kind === 'batch';
        const why = !sent ? null : (compareBlocked || compareProblem([entry], maxCompare));
        return el(doc, 'td', {className: 'queue-actions-cell'}, el(doc, 'div', {className: 'queue-actions'}, [
            entry.kind === 'batch' ? slot() : action('Open', 'open', entry, 'open'),
            iconAction(doc, 'a', 'Download', 'download', entry.name, {href: downloadUrl(entry.id), download: true, 'data-focus-key': `download:${entry.id}`}),
            !sent ? slot() : action('Send to Compare', 'compare', entry, why ? 'blocked' : 'compare', {
                'aria-disabled': why ? 'true' : null,
                'data-blocked-reason': why,
                'data-focus-key': `compare:${entry.id}`,
            }),
            entry.kind === 'comparison' ? slot() : action(entry.kind === 'workflow' ? 'Run' : 'Run again', entry.kind === 'workflow' ? 'run' : 'rerun', entry, entry.configFile ? 'rerun' : 'blocked', entry.configFile ? {} : {
                'aria-disabled': 'true',
                'data-blocked-reason': NO_WORKFLOW,
                'data-focus-key': `rerun:${entry.id}`,
            }),
            action('Edit details', 'edit', entry, 'details'),
            action('Delete', 'delete', entry, 'delete'),
        ]));
    }

    function entryRow(entry) {
        const s = entry.summary || {};
        const from = entry.origin ? byId(entry.origin) : null;
        // Runs of one command-line scenario share an origin that none was run again from.
        const again = from && !(entry.runner && from.runner);
        const about = [aboutLine(entry), entry.runner ? 'from the command line' : '', again ? `run again from “${from.name}”` : ''].filter(Boolean).join(' · ');
        const previous = previousOf(entry);
        const open = expanded.has(entry.id);
        const when = whenOf(entry);
        return el(doc, 'tr', {
            className: `saved-row saved-row--${entry.kind}${selected.has(entry.id) ? ' is-selected' : ''}`,
            'data-entry': entry.id,
        }, [
            el(doc, 'td', {className: 'saved-check'}, el(doc, 'label', {className: 'saved-check__hit'}, [
                Object.assign(el(doc, 'input', {type: 'checkbox', 'data-select': entry.id, 'data-focus-key': `select:${entry.id}`}), {checked: selected.has(entry.id)}),
                el(doc, 'span', {className: 'visually-hidden', text: `Select ${entry.name}`}),
            ])),
            el(doc, 'th', {scope: 'row', className: 'queue-name', tabindex: '-1', 'data-focus-key': `row:${entry.id}`}, [
                el(doc, 'span', {className: 'saved-tags'}, [
                    kindTag(entry),
                    entry.project ? el(doc, 'span', {className: 'saved-project'}, [el(doc, 'span', {className: 'visually-hidden', text: 'Project: '}), entry.project]) : null,
                ]),
                el(doc, 'span', {className: 'saved-name', text: entry.name}),
                about ? el(doc, 'span', {className: 'queue-note', text: about}) : null,
                entry.note ? el(doc, 'span', {className: 'queue-note saved-note', text: entry.note}) : null,
                entry.kind === 'batch' ? el(doc, 'button', {
                    type: 'button',
                    className: 'link-button queue-versions-toggle',
                    'aria-expanded': open ? 'true' : 'false',
                    'data-saved-action': 'runs',
                    'data-id': entry.id,
                    'data-focus-key': `runs:${entry.id}`,
                }, [open ? 'Hide runs' : 'Show runs', el(doc, 'span', {className: 'visually-hidden', text: ` of ${entry.name}`})]) : null,
                // A batch of several is compared run by run.
                previous && (entry.kind === 'report' || entry.summary?.runs === 1) ? comparePreviousButton(doc, entry.name, previous, {
                    'data-saved-action': 'compare-previous',
                    'data-id': entry.id,
                    'data-focus-key': `compare-previous:${entry.id}`,
                }) : null,
            ]),
            el(doc, 'td', {className: 'saved-when'}, [
                el(doc, 'time', {datetime: when, title: `Saved ${formatWhen(entry.savedAt, {full: true})}`, text: formatWhen(when)}),
                entry.ranAt ? null : el(doc, 'span', {className: 'queue-note', text: 'Saved'}),
            ]),
            countCell(doc, s.scans),
            countCell(doc, s.findings?.fail, 'fail'),
            countCell(doc, s.findings?.cantTell, 'cantTell'),
            el(doc, 'td', {className: 'queue-num', text: formatBytes(entry.bytes)}),
            entryActions(entry),
        ]);
    }

    /** The batch before one of several runs, when it has this run too. */
    function previousWith(entry, run) {
        const previous = run.file && entry.summary?.runs > 1 ? previousOf(entry) : null;
        return previous && matchingRun(run, runs.get(previous.id)?.items || []) ? previous : null;
    }

    function runRow(entry, run) {
        const previous = previousWith(entry, run);
        const named = {id: entry.id, name: run.name};
        const key = `${entry.id}:${run.id}`;
        const of = (name) => ({'data-run': run.id, 'data-focus-key': `${name}:${key}`});
        const ended = {done: '', error: 'Failed', cancelled: 'Cancelled', interrupted: 'Interrupted'}[run.status] ?? run.status;
        return el(doc, 'tr', {className: 'saved-run', 'data-run-of': entry.id}, [
            el(doc, 'td', {className: 'saved-check'}),
            el(doc, 'th', {scope: 'row', className: 'queue-name'}, [
                el(doc, 'span', {className: 'saved-name', text: run.name}),
                run.url ? el(doc, 'span', {className: 'queue-note', text: run.url}) : null,
                ended || run.error ? el(doc, 'span', {className: 'queue-note saved-run__problem', text: [ended, run.error].filter(Boolean).join(': ')}) : null,
                previous ? comparePreviousButton(doc, run.name, previous, {
                    'data-saved-action': 'compare-previous',
                    'data-id': entry.id,
                    ...of('compare-previous'),
                }) : null,
            ]),
            el(doc, 'td', {className: 'saved-when', text: formatWhen(run.finishedAt || run.startedAt)}),
            countCell(doc, run.scans),
            countCell(doc, run.findings?.fail, 'fail'),
            countCell(doc, run.findings?.cantTell, 'cantTell'),
            el(doc, 'td'),
            el(doc, 'td', {className: 'queue-actions-cell'}, run.file ? el(doc, 'div', {className: 'queue-actions'}, [
                action('Open', 'open', named, 'open-run', of('open-run')),
                iconAction(doc, 'a', 'Download', 'download', run.name, {href: downloadUrl(entry.id, run.id), download: true, 'data-focus-key': `download:${key}`}),
                action('Save as a report', 'save', named, 'save-run', of('save-run')),
            ]) : el(doc, 'span', {className: 'queue-note', text: 'No result'})),
        ]);
    }

    const wideRow = (entry, children) => el(doc, 'tr', {className: 'saved-run', 'data-run-of': entry.id}, [
        el(doc, 'td'),
        el(doc, 'td', {colspan: '7'}, children),
    ]);

    function runRows(entry) {
        const found = runs.get(entry.id);
        if (!found) return [wideRow(entry, 'Loading the runs…')];
        if (found.error) return [wideRow(entry, `Its runs could not be read: ${found.error}`)];
        const rows = found.items.slice(0, found.shown).map((run) => runRow(entry, run));
        const left = found.items.length - found.shown;
        if (left > 0) {
            rows.push(wideRow(entry, el(doc, 'button', {
                type: 'button',
                className: 'secondary-button',
                'data-saved-action': 'more-runs',
                'data-id': entry.id,
                'data-focus-key': `more-runs:${entry.id}`,
            }, `Show ${Math.min(left, RUNS_SHOWN)} more of ${plural(found.items.length, 'run')}`)));
        }
        return rows;
    }

    function table(list) {
        const all = Object.assign(el(doc, 'input', {type: 'checkbox', 'data-select-all': true, 'data-focus-key': 'select-all'}), {
            checked: list.every((e) => selected.has(e.id)),
            indeterminate: list.some((e) => selected.has(e.id)) && !list.every((e) => selected.has(e.id)),
        });
        const head = (text, className = null) => el(doc, 'th', {scope: 'col', className, text});
        return el(doc, 'div', {className: 'queue-table-wrap'}, el(doc, 'table', {className: 'queue-table saved-table'}, [
            el(doc, 'caption', {className: 'visually-hidden', text: 'Saved entries'}),
            el(doc, 'colgroup', {}, ['check', 'name', 'when', 'scans', 'fail', 'canttell', 'size', 'actions']
                .map((c) => el(doc, 'col', {className: `saved-col-${c}`}))),
            el(doc, 'thead', {}, el(doc, 'tr', {}, [
                el(doc, 'th', {scope: 'col', className: 'saved-check'}, el(doc, 'label', {className: 'saved-check__hit'}, [
                    all,
                    el(doc, 'span', {className: 'visually-hidden', text: `Select all ${list.length} shown`}),
                ])),
                head('Name'), head('Ran'),
                head('Scans', 'queue-num'), head('Failing', 'queue-num'), head('Can’t tell', 'queue-num'), head('Size', 'queue-num'),
                head('Actions'),
            ])),
            el(doc, 'tbody', {}, list.flatMap((e) => [entryRow(e), ...(e.kind === 'batch' && expanded.has(e.id) ? runRows(e) : [])])),
        ]));
    }

    function empty() {
        if (entries().length) {
            return el(doc, 'div', {className: 'queue-empty'}, [
                el(doc, 'p', {className: 'queue-empty__title', text: 'Nothing matches'}),
                el(doc, 'button', {type: 'button', className: 'secondary-button', 'data-saved-action': 'clear-filters', text: 'Clear search and filters'}),
            ]);
        }
        return el(doc, 'div', {className: 'queue-empty'}, [
            el(doc, 'p', {className: 'queue-empty__title', text: 'Nothing saved yet'}),
            el(doc, 'p', {className: 'hint queue-empty__text', text: 'Use Save on a report, on a batch or one of its runs in the queue, on a comparison, or on the configuration in the run workflow section. It stays here until you delete it.'}),
        ]);
    }

    function drawProjects() {
        const current = projectEl.value;
        const options = [['', 'All projects'], ...projects().map((p) => [`is:${p}`, p]),
            ...(entries().some((e) => !e.project) && projects().length ? [['none', 'No project']] : [])];
        const key = JSON.stringify(options);
        if (projectEl.dataset.key === key) return;
        projectEl.dataset.key = key;
        projectEl.replaceChildren(...options.map(([value, text]) => el(doc, 'option', {value, text})));
        projectEl.value = options.some(([value]) => value === current) ? current : '';
    }

    // One line, always there: what is shown, or what is selected and what can
    // be done with it.
    function drawBar(list) {
        const chosen = list.filter((e) => selected.has(e.id));
        const total = entries().length;
        const bytes = (chosen.length ? chosen : list).reduce((sum, e) => sum + (e.bytes || 0), 0);
        const text = chosen.length
            ? `${chosen.length} selected · ${formatBytes(bytes)}`
            : (list.length === total ? plural(total, 'entry', 'entries') : `${list.length} of ${plural(total, 'entry', 'entries')}`) + (list.length ? ` · ${formatBytes(bytes)}` : '');
        if (countEl.textContent !== text) countEl.textContent = text;
        countEl.hidden = !total;
        bulkEl.hidden = !chosen.length;
        const why = chosen.length ? (compareBlocked || compareProblem(chosen, maxCompare)) : null;
        const compare = bulkEl.querySelector('[data-bulk="compare"]');
        if (compare.dataset.busy !== 'true') {
            if (why) compare.setAttribute('aria-disabled', 'true');
            else compare.removeAttribute('aria-disabled');
        }
    }

    function render() {
        if (!state) return;
        const focusKey = listEl.contains(doc.activeElement) ? doc.activeElement.getAttribute('data-focus-key') : null;
        const scrolled = listEl.querySelector('.queue-table-wrap')?.scrollLeft || 0;
        drawProjects();
        const list = shown();
        // What a filter hides is not selected, so nothing unseen is acted on.
        const visible = new Set(list.map((e) => e.id));
        for (const id of selected) if (!visible.has(id)) selected.delete(id);

        listEl.replaceChildren(list.length ? table(list) : empty());
        if (scrolled) listEl.querySelector('.queue-table-wrap')?.scrollTo?.({left: scrolled});
        filtersEl.hidden = !entries().length;
        folderEl.textContent = `Saved in ${state.dir}`;
        drawBar(list);
        for (const key of busyKeys) setBusy(control(key), true);
        if (focusKey) control(focusKey)?.focus({preventScroll: true});
    }

    const control = (key) => listEl.querySelector(`[data-focus-key="${CSS.escape(key)}"]`);

    /* ---------- Reading ---------- */

    async function readMatches() {
        const query = searchEl.value.trim();
        searchSeq += 1;
        const seq = searchSeq;
        if (!query) {
            matches = null;
            return true;
        }
        const {ids} = await request(`/saved/search?q=${encodeURIComponent(query)}`);
        if (seq !== searchSeq) return false;
        matches = new Set(ids);
        return true;
    }

    const drawnFrom = () => JSON.stringify([state, matches && [...matches]]);

    function refresh() {
        if (refreshing) return refreshing;
        refreshing = (async () => {
            try {
                const before = drawnFrom();
                state = await request('/saved');
                for (const id of [...runs.keys()]) if (!byId(id)) runs.delete(id);
                await readMatches();
                if (statusEl.dataset.unread) {
                    delete statusEl.dataset.unread;
                    setStatus('');
                }
                // Drawn again only when it changed: a redraw loses a click under way.
                if (drawnFrom() !== before) {
                    render();
                    onChange();
                }
            } catch (err) {
                statusEl.dataset.unread = 'true';
                setStatus(`Could not read what is saved: ${err?.message || err}`, 'error');
            } finally {
                refreshing = null;
            }
        })();
        return refreshing;
    }

    // After a change here: a read already under way may be from before it.
    async function reread() {
        await refreshing;
        await refresh();
    }

    async function loadRuns(id) {
        const entry = byId(id);
        const previous = entry?.summary?.runs > 1 ? previousOf(entry) : null;
        await Promise.all([readRuns(id), previous && !runs.has(previous.id) ? readRuns(previous.id) : null]);
        render();
    }

    async function readRuns(id) {
        try {
            const {runs: items} = await request(`/saved/entries/${encodeURIComponent(id)}/runs`);
            runs.set(id, {items, shown: RUNS_SHOWN});
        } catch (err) {
            runs.set(id, {items: [], shown: 0, error: String(err?.message || err)});
        }
    }

    /* ---------- Actions ---------- */

    async function track(button, work) {
        const key = button.getAttribute('data-focus-key');
        if (key) busyKeys.add(key);
        setBusy(button, true);
        try {
            await work();
        } catch (err) {
            setStatus(String(err?.message || err), 'error');
        } finally {
            if (key) busyKeys.delete(key);
            setBusy(key ? control(key) || button : button, false);
        }
    }

    function selectionChanged() {
        const list = shown();
        for (const row of listEl.querySelectorAll('[data-entry]')) {
            const on = selected.has(row.getAttribute('data-entry'));
            row.classList.toggle('is-selected', on);
            row.querySelector('[data-select]').checked = on;
        }
        const all = listEl.querySelector('[data-select-all]');
        const count = list.filter((e) => selected.has(e.id)).length;
        if (all) {
            all.checked = count > 0 && count === list.length;
            all.indeterminate = count > 0 && count < list.length;
        }
        drawBar(list);
    }

    async function remove(chosen) {
        const one = chosen.length === 1;
        const bytes = formatBytes(chosen.reduce((sum, e) => sum + (e.bytes || 0), 0));
        const ok = await askToConfirm(doc, {
            title: one ? `Delete “${chosen[0].name}”?` : `Delete ${chosen.length} saved entries?`,
            text: `${one ? (chosen[0].kind === 'batch' ? 'The batch and all its runs are' : 'It is') : 'They are'} removed from the saved folder (${bytes}). This cannot be undone.`,
            confirmLabel: one ? 'Delete' : `Delete ${chosen.length} entries`,
            cancelLabel: one ? 'Keep it' : 'Keep them',
        });
        if (!ok) return;
        // Focus goes to the row after the last one deleted, else the one before.
        const order = shown().map((e) => e.id);
        const gone = new Set(chosen.map((e) => e.id));
        const last = order.findLastIndex((id) => gone.has(id));
        const next = order.slice(last + 1).find((id) => !gone.has(id)) || order.slice(0, last).findLast((id) => !gone.has(id));

        const {deleted, failed} = await request('/saved/delete', {ids: [...gone]});
        await reread();
        if (failed.length) setStatus(`${deleted.length ? `Deleted ${deleted.length}. ` : ''}Could not delete ${failed.map((f) => `“${f.name}” (${f.error})`).join(', ')}.`, 'error');
        else setStatus(one ? `Deleted “${chosen[0].name}”.` : `Deleted ${plural(chosen.length, 'entry', 'entries')}.`, 'ok');
        (next ? control(`row:${next}`) : (filtersEl.hidden ? countEl.closest('.saved-panel') : searchEl))?.focus();
    }

    async function editDetails(entry) {
        const saved = await askSavedDetails(doc, {
            title: `Edit ${KIND_LABELS[entry.kind].toLowerCase()} details`,
            values: entry,
            projects: projects(),
            onSubmit: async (details) => {
                try {
                    return await request(`/saved/entries/${encodeURIComponent(entry.id)}/details`, {...details, revision: entry.revision});
                } catch (err) {
                    // Changed elsewhere: the list shows it as it is now, and a
                    // second try starts from there.
                    await reread();
                    entry.revision = byId(entry.id)?.revision ?? entry.revision;
                    throw err;
                }
            },
        });
        if (!saved) return;
        await reread();
        setStatus(`Changed “${saved.name}”.`, 'ok');
        control(`details:${entry.id}`)?.focus();
    }

    async function setProject(chosen) {
        const same = new Set(chosen.map((e) => e.project || ''));
        const done = await askSavedDetails(doc, {
            title: `Set the project of ${plural(chosen.length, 'entry', 'entries')}`,
            values: {project: same.size === 1 ? [...same][0] : ''},
            projects: projects(),
            fields: ['project'],
            submitLabel: 'Set project',
            onSubmit: async ({project}) => ({...(await request('/saved/project', {ids: chosen.map((e) => e.id), project})), project}),
        });
        if (!done) return;
        await reread();
        const count = plural(done.changed.length, 'entry', 'entries');
        setStatus(done.project ? `Set the project of ${count} to “${done.project}”.` : `${count} now with no project.`, 'ok');
    }

    // The browser saves it as it comes: a link for one, a form's post into a
    // hidden frame for several.
    function download(chosen) {
        if (chosen.length === 1) {
            const link = el(doc, 'a', {href: downloadUrl(chosen[0].id), download: true, hidden: true});
            doc.body.append(link);
            link.click();
            link.remove();
            return;
        }
        let frame = doc.getElementById('saved-download-frame');
        if (!frame) {
            frame = el(doc, 'iframe', {id: 'saved-download-frame', name: 'saved-download-frame', hidden: true, title: 'Download'});
            // Only an answer that is not a download loads into it: an error.
            frame.addEventListener('load', () => {
                let said = '';
                try { said = JSON.parse(frame.contentDocument?.body?.textContent || '{}').error || ''; } catch { /* not an answer */ }
                if (said) setStatus(said, 'error');
            });
            doc.body.append(frame);
        }
        const form = el(doc, 'form', {method: 'post', action: '/saved/download.zip', target: frame.name, hidden: true}, [
            el(doc, 'input', {type: 'hidden', name: 'ids', value: JSON.stringify(chosen.map((e) => e.id))}),
        ]);
        doc.body.append(form);
        form.submit();
        form.remove();
        setStatus(`Downloading ${plural(chosen.length, 'entry', 'entries')} as one zip.`);
    }

    function clearFilters() {
        searchEl.value = '';
        searchSeq += 1;
        matches = null;
        kindEl.value = '';
        projectEl.value = '';
        daysEl.value = '0';
        render();
        searchEl.focus();
    }

    listEl.addEventListener('change', (event) => {
        const one = event.target.closest('[data-select]');
        if (one) {
            const id = one.getAttribute('data-select');
            if (one.checked) selected.add(id);
            else selected.delete(id);
            selectionChanged();
        } else if (event.target.closest('[data-select-all]')) {
            for (const e of shown()) {
                if (event.target.checked) selected.add(e.id);
                else selected.delete(e.id);
            }
            selectionChanged();
        }
    });

    listEl.addEventListener('click', (event) => {
        const button = event.target.closest('[data-saved-action]');
        if (!button || button.dataset.busy === 'true') return;
        const name = button.getAttribute('data-saved-action');
        if (name === 'clear-filters') {
            clearFilters();
            return;
        }
        const entry = byId(button.getAttribute('data-id'));
        if (!entry) return;
        const run = runs.get(entry.id)?.items.find((r) => r.id === button.getAttribute('data-run'));
        if (name === 'blocked') setStatus(button.getAttribute('data-blocked-reason'), 'error');
        else if (name === 'runs') {
            if (expanded.has(entry.id)) expanded.delete(entry.id);
            else {
                expanded.add(entry.id);
                if (!runs.has(entry.id) || runs.get(entry.id).error) {
                    runs.delete(entry.id);
                    loadRuns(entry.id);
                }
            }
            render();
            // Safari does not focus a clicked button, so the redraw kept none.
            control(`runs:${entry.id}`)?.focus({preventScroll: true});
        } else if (name === 'more-runs') {
            const found = runs.get(entry.id);
            const first = found.items[found.shown];
            found.shown += RUNS_SHOWN;
            render();
            control(`open-run:${entry.id}:${first.id}`)?.focus();
        } else if (name === 'open') track(button, () => onOpen(entry));
        else if (name === 'open-run' && run) track(button, () => onOpenRun(entry, run));
        else if (name === 'save-run' && run) track(button, () => onSaveRun(entry, run));
        else if (name === 'compare') track(button, () => onCompare([entry]));
        else if (name === 'compare-previous') track(button, () => onComparePrevious(entry, previousOf(entry), run || null));
        else if (name === 'rerun') track(button, () => onRerun(entry));
        else if (name === 'details') editDetails(entry).catch((err) => setStatus(String(err?.message || err), 'error'));
        else if (name === 'delete') remove([entry]).catch((err) => setStatus(String(err?.message || err), 'error'));
    });

    bulkEl.addEventListener('click', (event) => {
        const button = event.target.closest('[data-bulk]');
        if (!button || button.dataset.busy === 'true') return;
        const chosen = selection();
        const name = button.getAttribute('data-bulk');
        if (name === 'clear') {
            selected.clear();
            selectionChanged();
            // The bar goes with the selection: back to where it is made.
            control('select-all')?.focus();
        } else if (!chosen.length) return;
        else if (name === 'download') download(chosen);
        else if (name === 'ask') {
            if (chosen.length > MAX_ASKED) setStatus(`The chat takes ${MAX_ASKED} entries at most. Select fewer, or choose their project in the chat.`, 'error');
            else onAsk(chosen);
        }
        else if (name === 'compare') {
            const why = compareBlocked || compareProblem(chosen, maxCompare);
            if (why) setStatus(why, 'error');
            else track(button, () => onCompare(chosen));
        } else if (name === 'project') setProject(chosen).catch((err) => setStatus(String(err?.message || err), 'error'));
        else if (name === 'delete') remove(chosen).catch((err) => setStatus(String(err?.message || err), 'error'));
    });

    searchEl.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
            readMatches().then((current) => {
                if (!current) return;
                render();
                if (searchEl.value.trim()) setStatus(`${plural(shown().length, 'entry matches', 'entries match')}.`);
                else setStatus('');
            }, (err) => setStatus(`Could not search: ${err?.message || err}`, 'error'));
        }, searchDelayMs);
    });
    for (const select of [kindEl, projectEl, daysEl, sortEl]) {
        select.addEventListener('change', () => {
            render();
            if (select !== sortEl) setStatus(`${plural(shown().length, 'entry', 'entries')} shown.`);
        });
    }

    return {
        refresh: reread,
        setStatus,
        projects,
        entry: byId,
        previousOf,
        /** The chat is there to ask: `ask(entries)` opens it on them. */
        offerAsk(ask) {
            onAsk = ask;
            bulkEl.querySelector('[data-bulk="ask"]').hidden = false;
        },
        /** Goes to an entry's row, whatever the filters hid. */
        reveal(id) {
            if (!shown().some((e) => e.id === id)) clearFilters();
            const row = control(`row:${id}`);
            row?.scrollIntoView({block: 'center'});
            row?.focus({preventScroll: true});
        },
        setCompareBlocked(reason) {
            if ((reason || null) === compareBlocked) return;
            compareBlocked = reason || null;
            render();
        },
        setVisible(visible) {
            if (visible) refresh();
        },
    };
}
