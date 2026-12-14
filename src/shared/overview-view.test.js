'use strict';

// A scan at a glance as the lab and the extension both draw it
// (overview-view.js): the ring, the count tiles and the failures by impact.

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const V = require('./overview-view.js');
const I18N = require('./ui-i18n.js');

afterEach(() => { delete globalThis.A11Y_I18N; });

describe('the overview', () => {
    test('the ring says what passed, in words, and draws a segment per outcome', () => {
        const html = V.ringHtml({ fail: 66, cantTell: 2050, pass: 4433 });
        assert.match(html, /role="img" aria-label="4,433 of 6,549 checked criteria passed"/);
        assert.equal((html.match(/class="ring-arc /g) || []).length, 3);
        // Needs review is striped, in this ring's own pattern.
        const id = html.match(/<pattern id="(ring-hatch-\d+)"/)[1];
        assert.match(html, new RegExp('stroke:url\\(#' + id + '\\)'));
        assert.notEqual(V.ringHtml({ fail: 1, cantTell: 1, pass: 1 }).match(/<pattern id="(ring-hatch-\d+)"/)[1], id);
    });

    test('the ring keeps a long count inside its hole: shrunk, "/total" on its own line', () => {
        assert.match(V.ringHtml({ pass: 12, fail: 5 }), /class="ring-value" style="--len:/);
        assert.match(V.ringHtml({ pass: 4433, fail: 2116 }), /class="ring-value ring-value--stack" style="--len:5.0"/);
    });

    test('nothing counted, no ring; one outcome alone, a whole ring with no gap', () => {
        assert.equal(V.ringHtml({ fail: 0, cantTell: 0, pass: 0 }), '');
        const whole = V.ringHtml({ pass: 3 });
        assert.equal((whole.match(/class="ring-arc /g) || []).length, 1);
        assert.match(whole, /stroke-dasharray="163.36 0.00"/);
    });

    test('a tile: its count, marked zero when there is none, with its words', () => {
        assert.equal(V.tileHtml('fail', 1234, 'Failures', { sub: 'in 3 elements', glyph: '<i></i>' }),
            '<div class="stat-tile stat-tile--fail"><span class="stat-tile-head"><i></i><span class="stat-tile-label">Failures</span></span>' +
            '<span class="stat-tile-value">1,234</span><span class="stat-tile-sub">in 3 elements</span></div>');
        assert.match(V.tileHtml('pass', 0, 'Passed'), /stat-tile--pass is-zero/);
        assert.match(V.tileHtml('x', 1, '<b>'), /&lt;b&gt;/);
    });

    test('failures by impact: most severe first, each with its count in words', () => {
        const html = V.severityHtml({ moderate: 55, serious: 11, other: 1 });
        assert.deepEqual([...html.matchAll(/severity-seg--(\w+)" style/g)].map((m) => m[1]), ['serious', 'moderate', 'other']);
        assert.match(html, /aria-label="Failures by impact"/);
        assert.match(html, /<\/span>11 serious<\/li>/);
        assert.equal(V.severityHtml({}), '');
    });

    test('in the page\'s language and its numbers', () => {
        globalThis.A11Y_I18N = I18N.createI18n({ locale: 'de', catalogs: { de: require('../../extension/locales/de.json') } });
        assert.match(V.ringHtml({ pass: 4433, fail: 1 }), /4\.433/);
        const bar = V.severityHtml({ serious: 2 });
        assert.match(bar, /aria-label="Fehler nach Auswirkung"/);
        assert.match(bar, /<\/span>2 schwerwiegend<\/li>/);
    });
});
