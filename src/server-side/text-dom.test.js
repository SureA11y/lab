'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { createTextDocument } = require('./text-dom');
const { guidePageHtml } = require('../shared/report-guide-page.js');
const { guideSources } = require('./report-kit-files');
const { buildReportKit } = require('../shared/report-kit');

const payload = {
    reportVersion: 4, url: 'https://shop.example/', timestamp: '2026-03-02T10:00:00.000Z', scenarioName: 'Shop',
    scans: [{ id: 's1', url: 'https://shop.example/', canonical: { findings: [
        { ruleId: 'wcag-1.1.1-alt', title: 'Image alt', outcome: 'fail', severity: 'serious', occurrences: [{ target: ['img'], html: '<img src="a.png">', failureSummary: 'No "alt" & no name' }] },
    ] } }],
};

test('a guide page drawn as text is the page jsdom draws', () => {
    const jsdom = new JSDOM('').window.document;
    const pages = [
        buildReportKit({ payload, title: 'Shop', sources: guideSources(), reportHtml: 'Shop.html', reportJson: 'Shop.a11y-report.json' })['HOW-TO-READ.md'],
        '# A & B <c>\n\nText with "quotes", a\u00a0space, [a link](https://example.com/?a=1&b="2") and [an anchor](#a-b-c).\n\n1. one\n2. `code <x>`\n\n> quoted *em*\n\n---\n\n```\npre & <b>\n```\n\n| a \\| b | c |\n|---|---|\n| **x** | [y](#a-b-c) |',
    ];
    for (const markdown of pages) assert.equal(guidePageHtml(markdown, { doc: createTextDocument() }), guidePageHtml(markdown, { doc: jsdom }));
});

test('a text document refuses a selector it cannot match', () => {
    const main = createTextDocument().createElement('main');
    assert.throws(() => main.querySelectorAll('h2.title'), /by tag only/);
});
