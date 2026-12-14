'use strict';

/**
 * A report at a glance, at the top of its results: the share of checked
 * criteria that passed, as a ring; failures, questions and passes as tiles,
 * with the pages scanned; and the failures by impact, as a bar. Drawn by the
 * view the extension draws a scan's with (shared/overview-view.js, loaded
 * before the app's modules; its looks in shared/overview.css).
 *
 * Counted as the run's totals count them: each scan's findings, by outcome,
 * summed over the scans included in the report. A fact about these scans,
 * not a score, and never a claim that the pages conform.
 */

const IMPACTS = ['critical', 'serious', 'moderate', 'minor', 'info'];

const num = (n) => Number(n).toLocaleString('en');
const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;

/** The counts of the scans: { scans, fail, cantTell, pass, elements, byImpact }. */
export function overviewCounts(scans) {
    const out = { scans: 0, fail: 0, cantTell: 0, pass: 0, elements: 0, byImpact: {} };
    for (const scan of Array.isArray(scans) ? scans : []) {
        if (!scan || scan.skipped) continue;
        out.scans += 1;
        const findings = Array.isArray(scan.canonical?.findings) ? scan.canonical.findings : null;
        if (!findings) {
            const s = scan.summary || {};
            out.fail += Number(s.failCount) || 0;
            out.cantTell += Number(s.reviewCount) || 0;
            out.pass += Number(s.passesCount) || 0;
            continue;
        }
        for (const f of findings) {
            if (!f) continue;
            if (f.outcome === 'fail') {
                out.fail += 1;
                out.elements += Array.isArray(f.occurrences) ? f.occurrences.length : 0;
                const impact = IMPACTS.includes(f.severity) ? f.severity : 'other';
                out.byImpact[impact] = (out.byImpact[impact] || 0) + 1;
            } else if (f.outcome === 'cantTell') out.cantTell += 1;
            else if (f.outcome === 'pass') out.pass += 1;
        }
    }
    return out;
}

/** The overview's HTML, or '' for a report with nothing counted. */
export function overviewHtml(scans) {
    const view = globalThis.A11Y_OVERVIEW_VIEW;
    const c = overviewCounts(scans);
    if (!view || !c.scans || !(c.fail + c.cantTell + c.pass)) return '';
    return '<section class="report-overview" aria-label="At a glance">'
        + '<div class="ov-grid">'
        + view.ringHtml(c)
        + '<div class="stat-tiles">'
        + view.tileHtml('fail', c.fail, 'Failures', { sub: c.elements ? `in ${plural(c.elements, 'element', 'elements')}` : '' })
        + view.tileHtml('cantTell', c.cantTell, 'Needs review', { sub: 'to check by hand' })
        + view.tileHtml('pass', c.pass, 'Passed', { sub: 'criteria met' })
        + view.tileHtml('scans', c.scans, c.scans === 1 ? 'Scan' : 'Scans', { sub: 'pages and states' })
        + '</div></div>'
        + view.severityHtml(c.byImpact)
        + '</section>';
}
