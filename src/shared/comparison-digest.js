'use strict';

/**
 * comparison-digest.js (shared)
 *
 * A comparison as the chat's agent reads it (docs/design/report-chat-design.md):
 * what the diff engines concluded, and each failing element with what became
 * of it in every report. Elements are matched as the engines match them, by
 * rule, page path and selector.
 *
 * Browser: available as globalThis.A11Y_COMPARISON_DIGEST.
 * Node:    module.exports.
 */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./report-format.js'), require('./report-digest.js'));
    } else {
        root.A11Y_COMPARISON_DIGEST = factory(root.A11Y_REPORT_FORMAT, root.A11Y_REPORT_DIGEST);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (reportFormat, reportDigest) {

    const { pictureOf, rank, textKeeper, detailsOf, standardsOf } = reportDigest;
    const list = (v) => (Array.isArray(v) ? v : []);
    const ran = (scan) => scan && !scan.skipped && !scan.skipInfo;

    /** The reports' columns, the same for a pair as for a series. */
    function columnsOf(result) {
        if (result.columns) {
            return result.columns.map(({ label, identity, stats, health }) => ({
                label, date: identity.timestamp || '', engines: identity.engines,
                scans: stats.analyzed, failures: stats.failures, elements: stats.elements, score: stats.score,
                ...(health && !health.ok ? { problems: health.reasons } : {}),
            }));
        }
        const names = result.mode === 'ab' ? ['A', 'B'] : ['Baseline', 'Latest'];
        return [result.identityA, result.identityB].map((identity, i) => {
            const side = 'AB'[i];
            return {
                label: `${names[i]}: ${identity.label}`, date: identity.timestamp || '', engines: identity.engines,
                scans: list(result.compared[i].scans).filter(ran).length,
                failures: result.stats[`failures${side}`], elements: result.stats[`elements${side}`], score: result.stats[`score${side}`],
            };
        });
    }

    /** What makes the numbers less comparable than they look. */
    function cautionsOf(result, columns) {
        const out = [];
        if (result.document.pagesUnmatched) out.push('No page is in every report, so every failure reads as fixed or new.');
        if (result.document.criteriaMismatch) out.push('The reports were checked against different profiles and share none.');
        if (new Set(columns.map((c) => c.scans)).size > 1) out.push(`The reports did not scan the same number of pages (${columns.map((c) => c.scans).join(', ')}).`);
        if (new Set(columns.map((c) => JSON.stringify(c.engines))).size > 1) out.push('The reports were made with different engine versions: a rule that changed can change the results of a page that did not.');
        for (const c of columns) if (c.problems) out.push(`${c.label} did not complete cleanly: ${c.problems.join('; ')}`);
        return out;
    }

    /**
     * What became of an element, from its state in each report: "fail",
     * "review" (a person has to decide), "clear" or "unscanned" (its page is
     * not in the report).
     */
    function changeOf(states, ordered) {
        if (!ordered) {
            const failing = states.filter((s) => s === 'fail').length;
            return failing === states.length ? 'in all' : failing === 1 ? 'in one' : 'in some';
        }
        const last = states.at(-1);
        const first = states.indexOf('fail');
        if (last !== 'fail') return { review: 'to review', unscanned: 'not scanned' }[last] ?? 'fixed';
        if (states.slice(first).some((s) => s === 'clear' || s === 'review')) return 'came back';
        if (first === 0) return 'still failing';
        return states.slice(0, first).every((s) => s === 'unscanned') ? 'on a new page' : 'new';
    }

    function elementsOf(reports, ordered, keep, pictures) {
        const elements = new Map();
        const pagesIn = reports.map(() => new Set());
        reports.forEach((report, at) => {
            for (const scan of list(report.scans).filter(ran)) {
                pagesIn[at].add(reportFormat.pagePath(scan.url));
                for (const finding of list(scan.canonical?.findings)) {
                    if (finding.outcome !== 'fail' && finding.outcome !== 'cantTell') continue;
                    const rule = finding.ruleId || finding.id;
                    for (const occ of list(finding.occurrences)) {
                        const page = reportFormat.pagePath(occ.pageUrl || scan.url);
                        pagesIn[at].add(page);
                        const key = `${rule}\n${page}\n${reportFormat.elementTarget(occ)}`;
                        if (!elements.has(key)) elements.set(key, { rule, page, states: [] });
                        const element = elements.get(key);
                        if (finding.outcome === 'cantTell') { element.states[at] ??= 'review'; continue; }
                        element.states[at] = 'fail';
                        // As the last report that has it failing says it.
                        element.latest = { occ, finding, scan };
                    }
                }
            }
        });
        const seen = new Set();
        const found = [];
        for (const { rule, page, states, latest } of elements.values()) {
            if (!latest) continue;
            const { occ, finding, scan } = latest;
            let id = reportFormat.occurrenceIdOf(rule, occ, scan.url);
            while (seen.has(id)) id = `${id}-2`;
            seen.add(id);
            if (pictureOf(occ)) pictures.set(id, pictureOf(occ));
            const full = reports.map((_, at) => states[at] ?? (pagesIn[at].has(page) ? 'clear' : 'unscanned'));
            found.push({ id, rule, outcome: 'fail', page, states: full, change: changeOf(full, ordered), ...detailsOf(occ, finding, keep) });
        }
        return found;
    }

    function pagesOf(findings, columns) {
        const pages = new Map();
        for (const f of findings) {
            if (!pages.has(f.page)) pages.set(f.page, columns.map(() => 0));
            f.states.forEach((state, at) => {
                const counts = pages.get(f.page);
                if (state === 'unscanned') counts[at] = null;
                else if (state === 'fail' && counts[at] !== null) counts[at] += 1;
            });
        }
        const worst = (counts) => counts.at(-1) ?? 0;
        return [...pages].map(([page, counts]) => ({ page, counts })).sort((a, b) => worst(b.counts) - worst(a.counts));
    }

    /**
     * `result` is what diffReports or diffReportSeries gave, as it is on
     * screen; `context` what the reports are: "time", "versions" or "variants";
     * `pictures`, a Map, gets the address of each picture by finding id.
     */
    function buildComparisonDigest(result, { context = 'time' } = {}, pictures = new Map()) {
        const ordered = context !== 'variants';
        const { texts, keep } = textKeeper();
        const columns = columnsOf(result);
        const standards = new Map();
        for (const report of result.compared) {
            for (const scan of list(report.scans)) {
                for (const f of list(scan?.canonical?.findings)) {
                    if (f.outcome === 'fail' && !standards.has(f.ruleId || f.id)) standards.set(f.ruleId || f.id, standardsOf(f));
                }
            }
        }
        const findings = reportFormat.withPathPrefixes(result.document.pathPrefixes || [], () => elementsOf(result.compared, ordered, keep, pictures))
            .sort((a, b) => rank(a.severity) - rank(b.severity));
        const rules = result.rows.map((row) => ({
            id: row.ruleId, title: row.title, severity: row.severity, standards: standards.get(row.ruleId) || [],
            category: row.category, counts: row.counts || [row.aCount, row.bCount],
        }));
        return {
            version: 1, kind: 'comparison', context,
            title: result.document.title || '', note: result.document.note || '',
            columns: columns.map(({ engines, problems, ...column }) => column),
            headline: result.verdict.headline, lead: result.verdict.lead, narrative: list(result.narrative),
            cautions: cautionsOf(result, columns),
            pages: pagesOf(findings, columns), rules, findings, texts,
        };
    }

    return { buildComparisonDigest, changeOf };
}));
