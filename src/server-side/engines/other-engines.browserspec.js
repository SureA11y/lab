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

for (const file of ['./axe-engine', './htmlcs-engine', './alfa-engine']) {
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

for (const file of ['./axe-engine', './alfa-engine']) {
    describe(`${file} in shadow trees and iframes`, () => {
        const engine = require(file);

        test('places an element by its shadow host, and by its iframe when frames are scanned', async () => {
            const result = await engine.runOnPage(page, { selection: SELECTION, frames: true });
            assert.deepEqual(failing(result, '4.1.2').map((o) => o.shadowHostSelectors), [['#host']]);
            const [outside, inside] = failing(result, '1.1.1');
            assert.equal(outside.frameSelectors, undefined);
            assert.equal(inside.frameSelectors.length, 1);
            assert.deepEqual(await page.$$eval(inside.frameSelectors[0], (els) => els.map((e) => e.title)), ['Inner']);
        });
    });
}

describe('alfa-engine', () => {
    const engine = require('./alfa-engine');

    test('scans the elements in the scope alone', async () => {
        const result = await engine.runOnPage(page, { selection: SELECTION, contextSelector: 'p' });
        assert.equal(failing(result, '1.1.1').length, 0);
        assert.deepEqual(failing(result, '1.4.3').map((o) => o.html), ['<p style="color:#999">Faint text</p>']);
    });

    test('leaves the page as it was', async () => {
        const before = await page.content();
        await engine.runOnPage(page, { selection: SELECTION, frames: true });
        assert.equal(await page.content(), before);
    });

    test('names only the criteria of the scan\'s target', async () => {
        const scOf = async (level) => (await engine.runOnPage(page, { selection: { ...SELECTION, level } }))
            .canonical.findings.find((f) => f.ruleId === 'sia-r69' && f.outcome === 'fail').wcag.sc;
        assert.deepEqual(await scOf('AA'), ['1.4.3']);
        assert.deepEqual(await scOf('AAA'), ['1.4.3', '1.4.6']);
    });

    test('stops when the scan\'s time is over', async () => {
        await assert.rejects(engine.runOnPage(page, { selection: SELECTION, timeoutMs: 1 }), /did not finish/);
    });
});
