'use strict';

// A scan's results at a glance, drawn the same in the lab (its run summary
// and exported report) and in the extension (its panel and popup): the share
// of checked criteria that passed, as a ring; the counts, as tiles; and the
// failures by impact, as a bar with its legend. Its looks are in
// overview.css, beside it. Each page lays these out as it needs: what goes
// in a tile, and the grid around them, are the page's.
//
// The ring is a fact about the scans, not a score, and never a claim that
// the pages conform.

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.A11Y_OVERVIEW_VIEW = factory();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

    // The words and numbers in the language of the page that shows them:
    // where a page translates (ui-i18n.js sets globalThis.A11Y_I18N, as the
    // extension does), its language; otherwise English, as in the lab.
    const i18n = () => {
        const g = typeof globalThis !== 'undefined' ? globalThis : {};
        return g.A11Y_I18N || (g.A11Y_UI_I18N && g.A11Y_UI_I18N.fallback) || null;
    };
    function t(key, values) {
        const ui = i18n();
        if (ui && typeof ui.t === 'function') return ui.t(key, values);
        const v = values || {};
        return String(key).replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(v, k) ? String(v[k]) : m));
    }
    function num(n) {
        const ui = i18n();
        if (ui && typeof ui.formatNumber === 'function') return ui.formatNumber(n);
        return Number(n).toLocaleString('en');
    }
    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    // Failures by impact, most severe first; 'other' for a finding with none.
    const IMPACT_ORDER = ['critical', 'serious', 'moderate', 'minor', 'info', 'other'];
    // The legend's counts: "3 serious".
    const SEVERITY_COUNTS = {
        critical: (count) => t('{count} critical', { count }), serious: (count) => t('{count} serious', { count }),
        moderate: (count) => t('{count} moderate', { count }), minor: (count) => t('{count} minor', { count }),
        info: (count) => t('{count} info', { count }), other: (count) => t('{count} other', { count })
    };

    // The gap between the ring's segments, and the least a segment shows, in
    // the ring's units (its circumference is 163).
    const RING_GAP = 1.3;
    const RING_MIN_ARC = 0.8;
    // Each ring's own id for its stripes' pattern: a page holds several rings.
    let ringSeq = 0;

    /** The ring: the share of { fail, cantTell, pass } that passed; '' with nothing counted. */
    function ringHtml({ fail = 0, cantTell = 0, pass = 0 } = {}) {
        const total = fail + cantTell + pass;
        if (!total) return '';
        const r = 26;
        const c = 2 * Math.PI * r;
        const seg = (n) => (n / total) * c;
        // A thin gap between segments, so each reads as its own without its
        // colour: a real gap, which shows whatever the ring sits on. One
        // segment alone is a whole ring, with none.
        const parts = [['pass', seg(pass)], ['cantTell', seg(cantTell)], ['fail', seg(fail)]].filter((p) => p[1] > 0);
        const gap = parts.length > 1 ? RING_GAP : 0;
        // Needs review is striped, so the three read apart by more than
        // colour and the gap: its pattern, in this ring's own id.
        const hatch = 'ring-hatch-' + (++ringSeq);
        let offset = 0;
        const arcs = parts.map(([cls, len]) => {
            const shown = Math.max(len - gap, Math.min(len, RING_MIN_ARC));
            const out = '<circle class="ring-arc ring-arc--' + cls + '" cx="32" cy="32" r="' + r + '" stroke-dasharray="' +
                shown.toFixed(2) + ' ' + (c - shown).toFixed(2) + '" stroke-dashoffset="' + (-(offset + (len - shown) / 2)).toFixed(2) + '"' +
                (cls === 'cantTell' ? ' style="stroke:url(#' + hatch + ')"' : '') + '/>';
            offset += len;
            return out;
        }).join('');
        const defs = cantTell
            ? '<defs><pattern id="' + hatch + '" patternUnits="userSpaceOnUse" width="2.6" height="2.6" patternTransform="rotate(45)">' +
              '<rect class="ring-hatch-bg" width="2.6" height="2.6"/><rect class="ring-hatch-line" width="1" height="2.6"/></pattern></defs>'
            : '';
        // Long values stack "/total" under the number; --len is the widest
        // line in em, so big numbers shrink to stay inside the hole, not over
        // the arc, where they would lose contrast.
        const passText = num(pass);
        const totalText = num(total);
        const stack = passText.length + totalText.length > 6;
        const len = stack
            ? Math.max(passText.length, 0.6 * (totalText.length + 1))
            : passText.length + 0.7 * (1 + totalText.length);
        return (
            '<div class="ring" role="img" aria-label="' + esc(t('{pass} of {total} checked criteria passed', { pass: passText, total: totalText })) + '">' +
            '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">' + defs +
            '<g transform="rotate(-90 32 32)">' + arcs + '</g></svg>' +
            '<span class="ring-text" aria-hidden="true"><span class="ring-value' + (stack ? ' ring-value--stack' : '') + '" style="--len:' + len.toFixed(1) + '">' +
            esc(passText) + '<span class="ring-of">/' + esc(totalText) + '</span></span>' +
            '<span class="ring-label">' + esc(t('passed')) + '</span></span>' +
            '</div>'
        );
    }

    /**
     * A count as a tile: kind is fail, cantTell, pass or any other word (a
     * plain tile); label and sub are text, glyph is markup put before the label.
     */
    function tileHtml(kind, value, label, { sub = '', glyph = '' } = {}) {
        return '<div class="stat-tile stat-tile--' + esc(kind) + (value ? '' : ' is-zero') + '">' +
            '<span class="stat-tile-head">' + glyph + '<span class="stat-tile-label">' + esc(label) + '</span></span>' +
            '<span class="stat-tile-value">' + esc(num(value)) + '</span>' +
            (sub ? '<span class="stat-tile-sub">' + esc(sub) + '</span>' : '') +
            '</div>';
    }

    /** Failures by impact ({ serious: 3, ... }), as a bar and its legend; '' with none. */
    function severityHtml(byImpact) {
        const counts = byImpact || {};
        const order = IMPACT_ORDER.filter((k) => counts[k] > 0);
        if (!order.length) return '';
        return '<div class="severity">' +
            '<div class="severity-bar" aria-hidden="true">' +
            order.map((k) => '<span class="severity-seg severity-seg--' + k + '" style="flex-grow:' + counts[k] + '"></span>').join('') +
            '</div>' +
            '<ul class="severity-legend" aria-label="' + esc(t('Failures by impact')) + '">' +
            order.map((k) => '<li><span class="severity-dot severity-seg--' + k + '" aria-hidden="true"></span>' +
                esc(SEVERITY_COUNTS[k](num(counts[k]))) + '</li>').join('') +
            '</ul></div>';
    }

    return { ringHtml, tileHtml, severityHtml, IMPACT_ORDER, formatNumber: num };
});
