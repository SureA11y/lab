'use strict';

// The shadow at the edges of a box that scrolls (shared/scroll-shadow.js) is
// drawn by rules the app and the exported report share, from tokens each
// theme sets, in both stylesheets.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { readAppCss, readReportCss, readSharedCss } = require('./app-styles');

const TOKENS = fs.readFileSync(path.join(__dirname, 'tokens.css'), 'utf8');
const REPORT_OWN = fs.readFileSync(path.join(__dirname, '..', 'report', 'report.css'), 'utf8');

// The body of the first rule that starts with `selector {`, in one line.
function ruleBody(css, selector) {
    const at = css.indexOf(selector + ' {');
    if (at < 0) return null;
    return css.slice(at, css.indexOf('}', at) + 1).replace(/\s+/g, ' ');
}

// The blocks that set the card tokens for each theme, found by the light and
// the dark --elev-2 they carry: the base (light), an explicit dark theme, and
// dark by the system's preference.
function themeBlocks(css) {
    const blockAt = (at) => css.slice(css.lastIndexOf('{', at), css.indexOf('}', at) + 1).replace(/\s+/g, ' ');
    const light = css.indexOf('--elev-2: 0 6px 18px -6px');
    const darks = [];
    for (let at = css.indexOf('--elev-2: 0 10px 24px -8px'); at >= 0; at = css.indexOf('--elev-2: 0 10px 24px -8px', at + 1)) darks.push(at);
    return {
        base: light < 0 ? null : blockAt(light),
        dark: darks[0] === undefined ? null : blockAt(darks[0]),
        auto: darks[1] === undefined ? null : blockAt(darks[1]),
    };
}

describe('the scroll shadow styles', () => {
    const shared = readSharedCss();

    test('are shared with the exported report, overlay, edges, forced colours and print alike', () => {
        for (const piece of [
            '[data-scroll-shadow]::before {',
            '[data-scroll-more~="top"]::before',
            '[data-scroll-more~="bottom"]::before',
            '[data-scroll-more~="left"]::before',
            '[data-scroll-more~="right"]::before',
            '@property --scroll-shadow-top',
            '@media (forced-colors: active)',
            '@media print',
        ]) {
            assert.ok(shared.includes(piece), `${piece} is not in a report:shared block`);
            assert.ok(readReportCss().includes(piece), `${piece} does not reach the report`);
        }
    });

    test('the overlay takes no pointer events and sits above the rows', () => {
        const overlay = ruleBody(shared, '[data-scroll-shadow]::before');
        assert.match(overlay, /pointer-events: none/);
        assert.match(overlay, /position: sticky/);
        assert.match(overlay, /var\(--scroll-shadow-color\)/);
    });

    test('in forced colours the edge is a line of the text colour, and on paper there is none', () => {
        const forced = shared.slice(shared.indexOf('@media (forced-colors: active)'));
        assert.match(forced.slice(0, 800), /CanvasText/);
        const print = shared.slice(shared.indexOf('@media print'));
        assert.match(print.slice(0, 200), /\[data-scroll-shadow\]::before \{ display: none; \}/);
    });

    test('each theme sets its colour and size, in the app and in the report', () => {
        for (const [name, css] of [['tokens.css', TOKENS], ['report.css', REPORT_OWN]]) {
            const blocks = themeBlocks(css);
            for (const [theme, body] of Object.entries(blocks)) {
                assert.ok(body, `${name} has no ${theme} block`);
                assert.match(body, /--scroll-shadow-color:/, `${name} ${theme} sets no --scroll-shadow-color`);
                assert.match(body, /--scroll-shadow-size:/, `${name} ${theme} sets no --scroll-shadow-size`);
            }
        }
    });

    test('the scan list draws no shadows of its own any more', () => {
        for (const css of [readAppCss(), REPORT_OWN]) {
            const list = ruleBody(css, '.summary ol.scan-summary-list');
            assert.ok(list);
            assert.doesNotMatch(list, /no-repeat local/);
        }
    });
});
