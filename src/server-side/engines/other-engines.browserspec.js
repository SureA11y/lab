'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const { validateCanonical } = require('../canonical/validate-canonical');

const PAGE = `<!doctype html><html lang="en"><head><title>Page</title></head><body style="background:#fff"><main><h1>Page</h1>
<img src="data:,"><p style="color:#999">Faint text</p>
<div id="host"></div><iframe title="Inner" srcdoc="<html lang=en><title>In</title><main><img src='data:,'></main></html>"></iframe>
<script>document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<button></button>';</script>
</main></body></html>`;
const SELECTION = { version: '2.2', level: 'AA', profile: null, bestPractices: false };

let browser;
let page;
before(async () => {
    browser = await puppeteer.launch();
    page = await browser.newPage();
    await page.setContent(PAGE);
});
after(() => browser.close());

const failing = (result, sc) => result.canonical.findings
    .filter((f) => f.outcome === 'fail' && f.wcag.sc.includes(sc)).flatMap((f) => f.occurrences);

for (const file of ['./axe-engine', './htmlcs-engine']) {
    describe(file, () => {
        const engine = require(file);

        test('gives a valid canonical result with the page\'s failures', async () => {
            const result = await engine.runOnPage(page, { selection: SELECTION });
            assert.deepEqual(validateCanonical(result.canonical), { ok: true, errors: [] });
            assert.equal(failing(result, '1.1.1').length, 1);
            assert.equal(failing(result, '1.4.3').length, 1);
        });

        test('says a scope that matches nothing was not scanned', async () => {
            const { canonical } = await engine.runOnPage(page, { selection: SELECTION, contextSelector: '#none' });
            assert.deepEqual(canonical.findings, []);
            assert.deepEqual(canonical.notices.map((n) => n.code), ['context-unmatched']);
        });

        test('leaves out excluded elements', async () => {
            const result = await engine.runOnPage(page, { selection: SELECTION, excludeSelectors: ['img'] });
            assert.equal(failing(result, '1.1.1').length, 0);
        });
    });
}

describe('axe-engine in shadow trees and iframes', () => {
    const engine = require('./axe-engine');

    test('places an element by its shadow host, and by its iframe when frames are scanned', async () => {
        const result = await engine.runOnPage(page, { selection: SELECTION, frames: true });
        assert.deepEqual(failing(result, '4.1.2').map((o) => o.shadowHostSelectors), [['#host']]);
        assert.deepEqual(failing(result, '1.1.1').map((o) => o.frameSelectors || null), [null, ['iframe']]);
    });
});
