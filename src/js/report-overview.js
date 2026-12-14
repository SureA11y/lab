'use strict';

/**
 * A report at a glance, at the top of its results, as the extension draws
 * a scan's (extension/main-issues-table.js): the share of checked criteria
 * that passed, as a ring; failures, questions and passes as tiles, with the
 * pages scanned; and the failures by impact, as a bar.
 *
 * Counted as the run's totals count them: each scan's findings, by outcome,
 * summed over the scans included in the report. A fact about these scans,
 * not a score, and never a claim that the pages conform.
 */

const IMPACTS = ['critical', 'serious', 'moderate', 'minor', 'info'];
const IMPACT_LABEL = { critical: 'critical', serious: 'serious', moderate: 'moderate', minor: 'minor', info: 'info', other: 'other' };

const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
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

// The gap between the ring's segments, and the least a segment shows, in
// the ring's units (its circumference is 163; it is drawn 104 px wide).
const RING_GAP = 1.3;
const RING_MIN_ARC = 0.8;
// Each ring's own id for its stripes' pattern: a page holds several rings.
let ringSeq = 0;

function ringHtml({ fail, cantTell, pass }) {
    const total = fail + cantTell + pass;
    if (!total) return '';
    const r = 26;
    const c = 2 * Math.PI * r;
    const len = (n) => (n / total) * c;
    // A thin gap between segments, so each reads as its own without its
    // colour: a real gap, which shows whatever the ring sits on. One segment
    // alone is a whole ring, with none.
    const parts = [['pass', len(pass)], ['cantTell', len(cantTell)], ['fail', len(fail)]].filter(([, l]) => l > 0);
    const gap = parts.length > 1 ? RING_GAP : 0;
    // Needs review is striped, so the three read apart by more than colour
    // and the gap: its pattern, in this ring's own id.
    const hatch = `ov-ring-hatch-${++ringSeq}`;
    let offset = 0;
    const arcs = parts.map(([cls, l]) => {
        const shown = Math.max(l - gap, Math.min(l, RING_MIN_ARC));
        const striped = cls === 'cantTell' ? ` style="stroke:url(#${hatch})"` : '';
        const out = `<circle class="ov-ring-arc ov-ring-arc--${cls}" cx="32" cy="32" r="${r}" stroke-dasharray="${shown.toFixed(2)} ${(c - shown).toFixed(2)}" stroke-dashoffset="${(-(offset + (l - shown) / 2)).toFixed(2)}"${striped}/>`;
        offset += l;
        return out;
    }).join('');
    const defs = cantTell
        ? `<defs><pattern id="${hatch}" patternUnits="userSpaceOnUse" width="2.6" height="2.6" patternTransform="rotate(45)">`
            + '<rect class="ov-ring-hatch-bg" width="2.6" height="2.6"/><rect class="ov-ring-hatch-line" width="1" height="2.6"/></pattern></defs>'
        : '';
    // Long values stack "/total" under the number; --len is the widest line in
    // em, so big numbers shrink to stay inside the hole, not over the arc.
    const passText = num(pass);
    const totalText = num(total);
    const stack = passText.length + totalText.length > 6;
    const textLen = stack
        ? Math.max(passText.length, 0.6 * (totalText.length + 1))
        : passText.length + 0.65 * (1 + totalText.length);
    return `<div class="ov-ring" role="img" aria-label="${passText} of ${totalText} checked criteria passed">`
        + '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">'
        + `${defs}<g transform="rotate(-90 32 32)">${arcs}</g></svg>`
        + `<span class="ov-ring-text" aria-hidden="true"><span class="ov-ring-value${stack ? ' ov-ring-value--stack' : ''}" style="--len:${textLen.toFixed(1)}">${passText}<span class="ov-ring-of">/${totalText}</span></span>`
        + '<span class="ov-ring-label">passed</span></span></div>';
}

function tile(kind, value, label, sub) {
    return `<div class="ov-tile ov-tile--${kind}${value ? '' : ' is-zero'}">`
        + `<span class="ov-tile-label">${esc(label)}</span>`
        + `<span class="ov-tile-value">${num(value)}</span>`
        + (sub ? `<span class="ov-tile-sub">${esc(sub)}</span>` : '')
        + '</div>';
}

function severityHtml(byImpact, fail) {
    if (!fail) return '';
    const order = [...IMPACTS, 'other'].filter((k) => byImpact[k]);
    return '<div class="ov-severity">'
        + '<div class="ov-severity-bar" aria-hidden="true">'
        + order.map((k) => `<span class="ov-sev ov-sev--${k}" style="flex-grow:${byImpact[k]}"></span>`).join('')
        + '</div>'
        + '<ul class="ov-severity-legend" aria-label="Failures by impact">'
        + order.map((k) => `<li><span class="ov-sev-dot ov-sev--${k}" aria-hidden="true"></span>${num(byImpact[k])} ${IMPACT_LABEL[k]}</li>`).join('')
        + '</ul></div>';
}

/** The overview's HTML, or '' for a report with nothing counted. */
export function overviewHtml(scans) {
    const c = overviewCounts(scans);
    if (!c.scans || !(c.fail + c.cantTell + c.pass)) return '';
    return '<section class="report-overview" aria-label="At a glance">'
        + '<div class="ov-grid">'
        + ringHtml(c)
        + '<div class="ov-tiles">'
        + tile('fail', c.fail, 'Failures', c.elements ? `in ${plural(c.elements, 'element', 'elements')}` : '')
        + tile('cantTell', c.cantTell, 'Needs review', 'to check by hand')
        + tile('pass', c.pass, 'Passed', 'criteria met')
        + tile('scans', c.scans, c.scans === 1 ? 'Scan' : 'Scans', 'pages and states')
        + '</div></div>'
        + severityHtml(c.byImpact, c.fail)
        + '</section>';
}
