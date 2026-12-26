'use strict';

/**
 * What the chat's agent reads in the saved library
 * (docs/design/saved-library-design.md §11), when the reader lets it: only
 * the entries of the scope they chose, and nothing it does changes one.
 *
 * An entry goes by its id, and a run of a batch or a report of a comparison
 * by the id, a colon and its number: "2026-12-01-shop:2".
 */

const fs = require('fs');
const path = require('path');
const { buildReportDigest } = require('../../shared/report-digest');
const { buildComparisonDigest } = require('../../shared/comparison-digest');
const { diffReports } = require('../../shared/report-diff');
const { diffReportSeries } = require('../../shared/report-multi-diff');
const { hideSecrets, secretsOf } = require('../../shared/workflow-edits');
const { scrubAll } = require('../../shared/url-secrets');
const { specDocumentOf } = require('../../cli/check-spec');
const { runSpecFrom } = require('../run-queue');
const { count, outlineOf } = require('../../shared/digest-text');
const { reportTools } = require('./report-tools');
const { workflowText } = require('./workflow-text');
const { workflowTools } = require('./workflow-tools');

const PAGE = 40;
const MAX_IDS = 50;
const MAX_COMPARED = 6;
const REF = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?::(\d+))?$/;
const FINDING_TOOLS = ['list_findings', 'count_findings', 'read_finding'];

const string = (description) => ({ type: 'string', description });
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });
const oneLine = (s, max = 200) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max)}…` : t; };
const dayOf = (entry) => String(entry.ranAt || entry.savedAt || '').slice(0, 10);
const newestFirst = (a, b) => (Date.parse(b.ranAt || b.savedAt) || 0) - (Date.parse(a.ranAt || a.savedAt) || 0);

/**
 * The scope the page asks for, checked: { ids }, { project } ('' for the
 * entries with none) or { all: true }. Null for none; throws on anything else.
 */
function checkScope(scope) {
    if (scope === undefined || scope === null) return null;
    const keys = Object.keys(Object(scope));
    if (keys.length === 1) {
        if (scope.all === true) return { all: true };
        if (typeof scope.project === 'string') return { project: scope.project };
        if (Array.isArray(scope.ids) && scope.ids.length && scope.ids.length <= MAX_IDS && scope.ids.every((id) => typeof id === 'string')) return { ids: scope.ids };
    }
    throw new Error(`Choose a project, or ${MAX_IDS} saved entries at most`);
}

/** An entry on a line. Its counts are of rules in each scan, as the section shows them. */
function entryLine(entry) {
    const s = entry.summary || {};
    const about = entry.kind === 'workflow' ? [count(s.steps || 0, 'step'), s.rows ? `a batch of ${count(s.rows, 'row')}` : '', s.url]
        : entry.kind === 'comparison' ? [count(s.reports || 0, 'report')]
            : [entry.kind === 'batch' ? count(s.runs || 0, 'run') : '', count(s.scans || 0, 'scan'), `${s.findings?.fail ?? 0} failing`, `${s.findings?.cantTell ?? 0} can't tell`];
    return scrubAll(`- ${entry.id} | ${entry.kind} | "${oneLine(entry.name)}" | ${entry.project ? `project ${oneLine(entry.project)}` : 'no project'} | ${entry.ranAt ? 'ran' : 'saved'} ${dayOf(entry)} | ${about.filter(Boolean).join(', ')}${entry.note ? ` | note: ${oneLine(entry.note, 300)}` : ''}`);
}

/** Opens the scope in `library` for one answer. -> { entries, text, tools(kind, hears) } */
async function openSaved(library, scope) {
    const inScope = (e) => (scope.ids ? scope.ids.includes(e.id) : scope.all || (e.project || '') === scope.project);
    const entries = (await library.list()).entries.filter(inScope).sort(newestFirst);
    const byId = new Map(entries.map((e) => [e.id, e]));
    const digests = new Map();
    // Comparisons made for this answer, by the name the agent has for each.
    const made = new Map();

    function parse(ref) {
        const [, id, number] = REF.exec(String(ref || '').replace(/^#?saved:/, '')) || [];
        const entry = byId.get(id);
        if (!entry) throw new Error(`${ref}: not one of the saved entries you can look in`);
        return { entry, number };
    }

    async function jsonOf(entry, file) {
        const { root, rel } = await library.fileOf(entry.id, file);
        return JSON.parse(await fs.promises.readFile(path.join(root, rel), 'utf8'));
    }

    /** The parts a reference can name: [{ ref, name, file, line }]. */
    async function partsOf(entry) {
        if (entry.kind === 'batch') {
            return (await library.runsOf(entry.id)).map((run) => ({
                ref: `${entry.id}:${run.id}`, name: run.name, file: run.file,
                line: `${oneLine(run.name)}${run.url ? `, ${run.url}` : ''}: ${run.file ? `${count(run.scans || 0, 'scan')}, ${run.findings?.fail ?? 0} failing, ${run.findings?.cantTell ?? 0} can't tell` : `no result (${run.status})`}`,
            }));
        }
        const manifest = await jsonOf(entry, entry.file);
        return manifest.reports.map(({ file, name }, i) => ({ ref: `${entry.id}:${i + 1}`, name: name || path.basename(file), file, line: oneLine(name || path.basename(file)) }));
    }

    /** One report of the scope: { ref, entry, name, payload }. */
    async function reportOf(asked) {
        const { entry, number } = parse(asked);
        if (entry.kind === 'workflow') throw new Error(`${asked} is a workflow, with no results`);
        if (entry.kind === 'report') return { ref: entry.id, entry, name: entry.name, payload: await jsonOf(entry, entry.file) };
        const parts = (await partsOf(entry)).filter((p) => p.file);
        const part = number ? parts.find((p) => p.ref === `${entry.id}:${number}`) : parts.length === 1 && parts[0];
        if (!part) throw new Error(number ? `${asked} has no result` : `${asked} holds several reports: name one, such as ${parts[0]?.ref}`);
        return { ref: part.ref, entry, name: part.name, payload: await jsonOf(entry, part.file) };
    }

    // Its pictures stay where they are: `look_at` is for what is in view.
    const forAgent = (digest) => {
        const out = scrubAll(digest);
        for (const f of out.findings) delete f.picture;
        return out;
    };

    function compare(reports, { context = 'time', title = '' } = {}) {
        const payloads = reports.map(({ payload, name }) => ({ ...payload, reportName: name }));
        const order = context === 'time' ? undefined : 'given';
        const document = { title, note: '' };
        const result = payloads.length === 2
            ? diffReports(...payloads, { mode: context === 'variants' ? 'ab' : 'evolution', order, document })
            : diffReportSeries(payloads, { mode: context === 'variants' ? 'matrix' : 'trend', order, document });
        return forAgent(buildComparisonDigest(result, { context }));
    }

    /** Where each element of a comparison is: the last of its reports that has it, by its id. */
    async function placesOf(reports) {
        const places = new Map();
        for (const { ref } of reports) for (const f of (await digestOf(ref)).digest.findings) places.set(f.id, ref);
        return places;
    }

    /** The link of each element of a comparison that `text` names. */
    function linksOf(places, text) {
        const ids = [...new Set(text.match(/\bocc_[\w-]+/g))].filter((id) => places?.has(id));
        return ids.length ? ['', 'Link to each element you name:', ...ids.map((id) => `- ${id}: [words](#saved:${places.get(id)}/${id})`)] : [];
    }

    /** What the finding tools read for a reference: { digest, link }. */
    async function digestOf(ref) {
        const known = made.get(ref) || digests.get(ref);
        if (known) return known;
        const { entry, number } = parse(ref);
        let found;
        if (entry.kind === 'comparison' && !number) {
            const reports = await Promise.all((await partsOf(entry)).map((p) => reportOf(p.ref)));
            found = { entry, digest: compare(reports, { context: entry.summary?.context, title: entry.name }), link: `Link to it as [words](#saved:${entry.id}). Its elements have no link of their own.` };
        } else {
            const { payload, name, ref: own } = await reportOf(ref);
            const digest = buildReportDigest(payload.scans, { title: name, url: payload.url, date: payload.timestamp });
            found = { entry, name, digest: forAgent(digest), link: `Link to it as [words](#saved:${own}), and to one of its findings as [words](#saved:${own}/ID), ID being the finding's.` };
        }
        digests.set(ref, found);
        return found;
    }

    /** The workflow an entry is, or ran, as the chat reads one. */
    async function workflowOf(ref) {
        const { entry } = parse(ref);
        if (!entry.configFile) throw new Error(`${ref} kept no workflow`);
        const config = await jsonOf(entry, entry.configFile);
        const spec = runSpecFrom(specDocumentOf(config));
        const own = { actions: spec.actions || [], customSteps: spec.customSteps || [] };
        const rows = config.batch?.rows || [];
        const varNames = [...new Set([...Object.keys(spec.vars || {}), ...rows.flatMap((r) => Object.keys(r?.vars || {}))])];
        const url = config.url || spec.url || '';
        return {
            version: 1, kind: 'workflow', vars: varNames, ...hideSecrets(own),
            ...scrubAll({
                name: entry.name, url,
                ...(rows.length ? { savedBatch: { on: config.batch.enabled !== false, rows: rows.map((r) => String(r?.name || r?.url || '')), varNames } } : {}),
            }, secretsOf({ ...own, url })),
        };
    }

    function text() {
        const what = scope.ids ? 'The saved entries the reader chose' : scope.all ? 'Everything the reader saved' : scope.project ? `The project "${oneLine(scope.project)}"` : 'The entries with no project';
        const shown = entries.length <= PAGE;
        return `What you can look in of the reader's saved entries now: ${what}, ${count(entries.length, 'entry', 'entries')}.${entries.length ? (shown ? `\n${entries.map(entryLine).join('\n')}` : ' Find them with search_saved.') : ''}`;
    }

    /** The tools for a chat, whose own are `base`: the ones that read a report or a workflow take an entry too. */
    function tools(base, { onUse = () => {} } = {}) {
        const inView = new Map(base.map((tool) => [tool.name, tool]));
        const read = (entry, words, name = entry.name) => onUse(`${words} “${oneLine(name, 60)}”`, { saved: { id: entry.id, name: entry.name } });
        const entryInput = (optional) => string(`A saved entry's id, one of its runs or reports ("id:2"), or a comparison made with compare_saved${optional ? '. Left out, what is in view' : ''}`);

        /** One of the chat's tools, for an entry when it is given one. */
        const withEntry = (name, input, required, run) => {
            const own = inView.get(name);
            const model = own || input;
            return {
                name, description: `${model.description} ${own ? 'With "entry", those of a saved entry.' : 'Of a saved entry.'}`,
                input: object({ entry: entryInput(!!own), ...input.input.properties, ...(own?.input.properties || {}) }, [...(own ? [] : ['entry']), ...required]),
                run: ({ entry, ...rest }) => (entry ? run(entry, rest) : own ? own.run(rest) : Promise.reject(new Error('Say which saved entry'))),
            };
        };

        // Only their names, descriptions and inputs are read from these.
        const blank = { kind: undefined, findings: [], texts: [], scans: [], rules: [] };
        const none = { skills: [], references: [] };
        const models = [reportTools(blank, none), reportTools({ ...blank, kind: 'comparison' }, none)];
        const findingTools = FINDING_TOOLS.map((name) => {
            const [ofReport, ofComparison] = models.map((list) => list.find((t) => t.name === name));
            const properties = { ...ofComparison.input.properties, ...ofReport.input.properties };
            if (properties.by) properties.by = { ...properties.by, enum: [...new Set([...ofReport.input.properties.by.enum, ...ofComparison.input.properties.by.enum])] };
            const tool = withEntry(name, { ...ofReport, input: object(properties) }, ofReport.input.required || [], async (ref, rest) => {
                const { entry, name: called, digest, link, places } = await digestOf(ref);
                if (entry) read(entry, 'Reading', called);
                const found = await reportTools(digest, none).find((t) => t.name === name).run(rest);
                return [link, '', found, ...linksOf(places, found)].join('\n');
            });
            if (properties.by) tool.input.properties.by = properties.by;
            return tool;
        });
        const steps = workflowTools({ actions: [], customSteps: [] }).find((t) => t.name === 'read_steps');
        const readSteps = withEntry('read_steps', steps, steps.input.required, async (ref, rest) => {
            read(parse(ref).entry, 'Reading the steps of');
            return workflowTools(await workflowOf(ref)).find((t) => t.name === 'read_steps').run(rest);
        });

        const replaced = new Set([...FINDING_TOOLS, 'read_steps']);
        return [
            ...base.filter((tool) => !replaced.has(tool.name)), ...findingTools, readSteps,
            {
                name: 'search_saved',
                description: `Finds saved entries, the latest first, ${PAGE} at a time: id, kind, name, project, date, counts and note. The words are looked for in names, projects, notes, workflows and page addresses. Every filter is optional.`,
                input: object({
                    words: string('All of them have to be in it'),
                    kind: { type: 'string', enum: ['report', 'batch', 'workflow', 'comparison'] },
                    from: string('First day, such as 2026-01-31'), to: string('Last day'),
                    offset: { type: 'integer', minimum: 0, description: 'Where to start, for the next page' },
                }),
                async run({ words = '', kind, from, to, offset = 0 }) {
                    onUse('Looking in what is saved');
                    const matches = words.trim() ? new Set(await library.search(words)) : null;
                    const found = entries.filter((e) => (!matches || matches.has(e.id)) && (!kind || e.kind === kind) && (!from || dayOf(e) >= from) && (!to || dayOf(e) <= to));
                    if (!found.length) return 'No entry matches, of the ones you can look in.';
                    const next = Math.min(offset + PAGE, found.length);
                    return [`${count(found.length, 'entry', 'entries')}, showing ${offset + 1} to ${next}:`, ...found.slice(offset, next).map(entryLine),
                        ...(next < found.length ? [`For more, ask again with offset ${next}.`] : [])].join('\n');
                },
            },
            {
                name: 'read_saved',
                description: 'Reads the outline of a saved entry: a report\'s scans and rules, a batch\'s runs, what a comparison concluded, or a workflow\'s steps. For the findings of one, use the finding tools with its id.',
                input: object({
                    entry: string('Its id, or one of its runs or reports, "id:2"'),
                    what: { type: 'string', enum: ['results', 'workflow'], description: 'For a result, "workflow" gives the one it ran' },
                }, ['entry']),
                async run({ entry: ref, what = 'results' }) {
                    const { entry, number } = parse(ref);
                    read(entry, 'Reading');
                    const line = entryLine(entry);
                    if (entry.kind === 'workflow' || what === 'workflow') return `${line}\nLink to it as [words](#saved:${entry.id}).\n\n${workflowText(await workflowOf(ref))}`;
                    const parts = entry.kind === 'report' || number ? [] : (await partsOf(entry)).map((p) => scrubAll(`- ${p.ref}: ${p.line}`));
                    if (entry.kind === 'batch' && !number) return [line, `Link to it as [words](#saved:${entry.id}).`, '', 'Its runs:', ...parts].join('\n');
                    const { digest, link } = await digestOf(ref);
                    return [line, link, '', outlineOf(digest), ...(parts.length ? ['', 'Its reports, to read one by one:', ...parts] : [])].join('\n');
                },
            },
            {
                name: 'compare_saved',
                description: `Compares two to ${MAX_COMPARED} saved results as the app's Compare does, and gives what became of each failing element. The answer names the comparison, to read its elements with the finding tools.`,
                input: object({
                    entries: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: MAX_COMPARED, description: 'Ids of reports, or of runs or reports in an entry, "id:2"' },
                    as: { type: 'string', enum: ['time', 'versions', 'variants'], description: 'time: one site over time, ordered by date (when left out). versions: in the order given. variants: with no order' },
                }, ['entries']),
                async run({ entries: refs, as = 'time' }) {
                    if (new Set(refs).size !== refs.length || refs.length < 2 || refs.length > MAX_COMPARED) throw new Error(`Give two to ${MAX_COMPARED} different ones`);
                    const reports = await Promise.all(refs.map(reportOf));
                    for (const { entry, name } of reports) read(entry, 'Comparing', name);
                    const digest = compare(reports, { context: as });
                    const id = `comparison-${made.size + 1}`;
                    if (as === 'time') reports.sort((a, b) => (Date.parse(a.payload.timestamp) || 0) - (Date.parse(b.payload.timestamp) || 0));
                    const link = `It has no link of its own. Link the results compared, ${reports.map((r) => `[words](#saved:${r.ref})`).join(', ')}, and each element you name as the finding tools say.`;
                    made.set(id, { digest, link, places: await placesOf(reports) });
                    return [`This comparison is "${id}" for the finding tools, in this answer only.`, link, '', outlineOf(digest)].join('\n');
                },
            },
        ];
    }

    return { entries, text, tools };
}

module.exports = { MAX_IDS, checkScope, openSaved };
