'use strict';

// The report at a glance (report-overview.js): counted as the run's totals
// count, drawn as the extension draws a scan's.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

let mod;
async function load() {
    // The view the page loads before the app's modules.
    globalThis.A11Y_OVERVIEW_VIEW = require('../shared/overview-view.js');
    if (!mod) mod = await import('./report-overview.js');
    return mod;
}

const scan = (findings, extra = {}) => ({ canonical: { findings }, ...extra });
const f = (outcome, severity, n = 1) => ({ outcome, severity, occurrences: Array.from({ length: n }, () => ({})) });

describe('report overview', () => {
    test('sums each scan\'s findings by outcome, and the failing elements', async () => {
        const { overviewCounts } = await load();
        const c = overviewCounts([
            scan([f('fail', 'serious', 2), f('cantTell', 'moderate'), f('pass')]),
            scan([f('fail', 'critical'), f('pass'), f('pass')]),
            scan([f('fail', 'serious')], { skipped: true })
        ]);
        assert.deepEqual({ ...c, byImpact: { ...c.byImpact } }, {
            scans: 2, fail: 2, cantTell: 1, pass: 3, elements: 3, byImpact: { serious: 1, critical: 1 }
        });
    });

    test('a scan without findings counts from its summary', async () => {
        const { overviewCounts } = await load();
        const c = overviewCounts([{ summary: { failCount: 4, reviewCount: 2, passesCount: 9 } }]);
        assert.equal(c.fail, 4);
        assert.equal(c.cantTell, 2);
        assert.equal(c.pass, 9);
    });

    test('draws the ring, the tiles and the bar, with words beside the colours', async () => {
        const { overviewHtml } = await load();
        const html = overviewHtml([scan([f('fail', 'serious', 3), f('cantTell', 'minor'), f('pass'), f('pass')])]);
        assert.match(html, /aria-label="2 of 4 checked criteria passed"/);
        assert.match(html, /Failures<\/span><\/span><span class="stat-tile-value">1<\/span><span class="stat-tile-sub">in 3 elements/);
        assert.match(html, /aria-label="Failures by impact"/);
        assert.match(html, /1 serious<\/li>/);
    });

    test('nothing to show, nothing drawn', async () => {
        const { overviewHtml } = await load();
        assert.equal(overviewHtml([]), '');
        assert.equal(overviewHtml([scan([])]), '');
    });
});
