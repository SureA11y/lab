'use strict';

// Real-Chrome test of the saved section with its server: saving, opening, saving
// over, running again and loading from it, as a person would.
//
// Not named *.test.js, so `npm test` does not need Chrome; run with
//   npm run test:dom

const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const puppeteer = require('puppeteer');

const { executeWorkflowRun } = require('../server-side/workflow-run');
const { closeBrowser } = require('../server-side/a11y-runner');

const ROOT = path.resolve(__dirname, '..', '..');
const PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fixture</title></head>'
    + '<body><main><h1>Fixture</h1><img src="/none.png"><a href="#"></a></main></body></html>';
const QUEUE = `saved-library-spec-${process.pid}`;

let temp;
let site;
let siteUrl;
let server;
let base;
let browser;
let reportFile;
let page;
let errors;

before(async () => {
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-library-'));
    site = http.createServer((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGE); });
    await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
    siteUrl = `http://127.0.0.1:${site.address().port}/`;
    const { payload } = await executeWorkflowRun({ url: siteUrl, actions: [{ type: 'a11yScan', label: 'Fixture', screenshotView: false }] });
    reportFile = path.join(temp, 'fixture.a11y-report.json');
    fs.writeFileSync(reportFile, JSON.stringify(payload));

    const port = await new Promise((resolve) => {
        const probe = net.createServer().listen(0, '127.0.0.1', () => {
            const free = probe.address().port;
            probe.close(() => resolve(free));
        });
    });
    server = spawn(process.execPath, ['server.js'], {
        cwd: ROOT,
        env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', A11Y_QUEUE_DIR: QUEUE, A11Y_SAVED_DIR: path.join(temp, 'saved') },
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    base = `http://127.0.0.1:${port}`;
    await new Promise((resolve, reject) => {
        server.stdout.on('data', (chunk) => { if (String(chunk).includes('listening on')) resolve(); });
        server.on('exit', (code) => reject(new Error(`the server exited (${code})`)));
    });
    browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
});

after(async () => {
    await browser?.close();
    await closeBrowser();
    if (server && server.exitCode === null) {
        server.removeAllListeners('exit');
        const exited = new Promise((resolve) => server.once('exit', resolve));
        server.kill();
        await exited;
    }
    fs.rmSync(path.join(ROOT, 'reports', QUEUE), { recursive: true, force: true });
    fs.rmSync(temp, { recursive: true, force: true });
    await new Promise((resolve) => site.close(resolve));
});

beforeEach(async () => {
    fs.rmSync(path.join(temp, 'saved'), { recursive: true, force: true });
    const context = await browser.createBrowserContext();
    page = await context.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + '/', { waitUntil: 'networkidle0' });
});

afterEach(async () => {
    const seen = errors;
    await page.browserContext().close();
    assert.deepEqual(seen, []);
});

const says = (id, pattern, timeout = 15000) => page.waitForFunction(
    (sel, source) => new RegExp(source).test(document.querySelector(sel).textContent), { timeout }, id, pattern);
const DIALOG = '.saved-details-dialog[open]';

async function submitDetails(name = null) {
    await page.waitForSelector(DIALOG);
    if (name !== null) await page.$eval(`${DIALOG} input[type="text"]`, (el, value) => { el.value = value; }, name);
    await page.click(`${DIALOG} button[type="submit"]`);
}

async function saveWorkflow(name) {
    await page.click('#mode-run');
    await page.$eval('#url-input', (el, url) => { el.value = url; el.dispatchEvent(new Event('input', { bubbles: true })); }, siteUrl);
    await page.click('#keep-config-button');
    await submitDetails(name);
    await says('#statusRun', `^Saved “${name}”`);
}

async function saveReport(name) {
    await page.click('#mode-open');
    await (await page.$('#resultsFiles')).uploadFile(reportFile);
    await page.waitForSelector('.save-report-btn', { timeout: 30000 });
    await page.click('.save-report-btn');
    await submitDetails(name);
    await says('#statusReport', `^Saved “${name}”`);
}

async function rows(count) {
    await page.click('#mode-saved');
    await page.waitForFunction((n) => document.querySelectorAll('.saved-row').length === n, {}, count);
    return page.$$eval('.saved-row .saved-name', (list) => list.map((n) => n.textContent));
}

const saved = async () => (await fetch(`${base}/saved`)).json();

test('a report and a workflow are saved, listed, opened and deleted', async () => {
    await saveWorkflow('Checkout flow');
    await saveReport('Release 3.2');
    assert.deepEqual(await rows(2), ['Release 3.2', 'Checkout flow']);
    assert.equal(await page.$eval('#results-container', (el) => el.checkVisibility()), false, 'the report stays in its own section');

    await page.click('.saved-row--report [data-saved-action="open"]');
    await says('#statusReport', '^Opened “Release 3.2”');
    await page.click('#mode-saved');
    await page.$eval('#url-input', (el) => { el.value = ''; });
    await page.click('.saved-row--workflow [data-saved-action="open"]');
    await says('#statusRun', '^Opened “Checkout flow”');
    assert.equal(await page.$eval('#url-input', (el) => el.value), siteUrl);

    await page.click('#mode-saved');
    await page.click('[data-select-all]');
    await page.click('[data-bulk="delete"]');
    await page.waitForSelector('.confirm-dialog__actions button');
    await page.click('.confirm-dialog__actions button');
    await says('#saved-list', 'Nothing saved yet');
});

test('an opened workflow is saved over, or as a new one', async () => {
    await saveWorkflow('Checkout flow');
    await rows(1);
    await page.click('[data-saved-action="open"]');
    await says('#statusRun', '^Opened “Checkout flow”');
    assert.equal(await page.$eval('#config-origin', (el) => el.textContent), 'From “Checkout flow”, in the saved section.');
    await page.$eval('#url-input', (el, url) => { el.value = `${url}next`; }, siteUrl);
    await page.click('#keep-config-button');
    await submitDetails();
    await says('#statusRun', '^Saved over “Checkout flow”');
    const { entries } = await saved();
    assert.deepEqual(entries.map((e) => [e.name, e.summary.url]), [['Checkout flow', `${siteUrl}next`]]);

    await page.click('#keep-config-button');
    await page.waitForSelector(DIALOG);
    await page.click(`${DIALOG} input[value="new"]`);
    await submitDetails('Checkout, short');
    await says('#config-origin', 'From “Checkout, short”');
    assert.equal((await saved()).entries.length, 2);
});

test('a report is saved over in its review; with other scans, only as a new entry', async () => {
    await saveReport('Release 3.2');
    await rows(1);
    await page.click('[data-saved-action="open"]');
    await says('#statusReport', '^Opened “Release 3.2”');
    await page.waitForSelector('.save-report-btn');
    await page.waitForFunction(() => !document.querySelector('#activity [data-state="running"]'));
    await page.click('.save-report-btn');
    await submitDetails('Release 3.2, reviewed');
    await says('#statusReport', '^Saved over “Release 3.2, reviewed”');
    const { entries } = await saved();
    assert.deepEqual(entries.map((e) => [e.name, e.content]), [['Release 3.2, reviewed', 2]]);

    // Saved from elsewhere meanwhile: refused, then offered as a new one.
    await fetch(`${base}/saved/entries/${entries[0].id}/review`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Mine', content: 2 }),
    });
    await page.click('.save-report-btn');
    await submitDetails();
    await page.waitForSelector(`${DIALOG} .saved-dialog-warning`);
    assert.equal(await page.$(`${DIALOG} input[type="radio"]`), null);
    await submitDetails('My copy');
    await says('#statusReport', '^Saved “My copy”');
    assert.equal((await saved()).entries.length, 2);
});

test('a workflow runs from the saved section, and its saved result says where it came from', async () => {
    await saveWorkflow('Checkout flow');
    await rows(1);
    await page.click('[data-saved-action="rerun"]');
    await page.waitForSelector('.saved-rerun-dialog button');
    await page.click('.saved-rerun-dialog button');
    await says('#queue-status', '^Queued “Checkout flow”: 1 run');
    assert.equal(await page.$eval('#mode-queue', (el) => el.getAttribute('aria-current')), 'page');
    await page.waitForSelector('#queue-sessions [data-queue-action="save"]', { timeout: 60000 });
    await page.click('#queue-sessions [data-queue-action="save"]');
    await submitDetails('Release 3.3');
    await says('#queue-status', '^Saved “Release 3.3”');
    const { entries } = await saved();
    assert.equal(entries[0].origin, entries[1].id);
    await rows(2);
    assert.match(await page.$eval('.saved-row--batch', (el) => el.textContent), /run again from “Checkout flow”/);

    await page.click('.saved-row--batch [data-saved-action="rerun"]');
    await page.waitForSelector('.saved-rerun-dialog button');
    await page.click('.saved-rerun-dialog button.secondary-button');
    await says('#statusRun', '^Loaded the workflow of “Release 3.3”');
    assert.match(await page.$eval('#config-origin', (el) => el.textContent), /From “Release 3.3”/);
});

test('the loaders take what is saved', async () => {
    const pick = async (keys) => {
        await page.waitForSelector('.saved-pick[open] [data-pick]');
        for (const i of keys) await (await page.$$('.saved-pick [data-pick]'))[i].click();
        await page.click('.saved-pick button[type="submit"]');
        await page.waitForSelector('.saved-pick', { hidden: true });
    };
    const fromMenu = async (label) => {
        await page.click('.config-actions .split-button__chevron');
        await page.evaluate((text) => [...document.querySelectorAll('.config-actions [role="menuitem"]')].find((b) => b.textContent.includes(text)).click(), label);
    };
    await saveWorkflow('Checkout flow');
    await saveReport('Release 3.2');

    await page.click('#mode-run');
    await page.$eval('#url-input', (el) => { el.value = ''; });
    await fromMenu('Load from saved');
    await pick([0]);
    await says('#statusRun', '^Opened “Checkout flow”');
    assert.equal(await page.$eval('#url-input', (el) => el.value), siteUrl);
    await fromMenu('Append from saved');
    await pick([0]);
    await says('#statusRun', '[Aa]ppended');

    await page.reload({ waitUntil: 'networkidle0' });
    await page.click('#mode-open');
    await page.click('#results-saved-btn');
    await pick([0]);
    await says('#statusReport', '^Opened “Release 3.2”');

    await page.waitForSelector('.save-report-btn');
    await page.waitForFunction(() => { document.querySelector('.save-report-btn').click(); return document.querySelector('.saved-details-dialog input[value="new"]'); });
    await page.click(`${DIALOG} input[value="new"]`);
    await submitDetails('Release 3.3');
    await says('#statusReport', '^Saved “Release 3.3”');
    await page.click('#mode-compare');
    await page.click('#compare-saved');
    await pick([0, 1]);
    await page.waitForFunction(() => document.querySelectorAll('#compare-reports > li').length === 2, { timeout: 30000 });
});

test('a comparison is saved, opened, saved over, and as a new one with other reports', async () => {
    const pickAll = async () => {
        await page.waitForSelector('.saved-pick[open] [data-pick]');
        for (const box of await page.$$('.saved-pick [data-pick]')) await box.click();
        await page.click('.saved-pick button[type="submit"]');
    };
    const chips = (n) => page.waitForFunction((count) => document.querySelectorAll('#compare-reports > li').length === count, { timeout: 15000 }, n);
    const ready = () => page.waitForFunction(() => !document.querySelector('#compare-save').disabled, { timeout: 15000 });
    await saveReport('Release 3.1');
    await page.waitForFunction(() => { document.querySelector('.save-report-btn').click(); return document.querySelector('.saved-details-dialog input[value="new"]'); });
    await page.click(`${DIALOG} input[value="new"]`);
    await submitDetails('Release 3.2');
    await says('#statusReport', '^Saved “Release 3.2”');
    await page.click('#mode-compare');
    assert.equal(await page.$eval('#compare-save', (b) => b.disabled), true);
    await page.click('#compare-saved');
    await pickAll();
    await chips(2);
    await ready();
    await page.click('#compare-save');
    await submitDetails('3.2 against 3.1');
    await says('#compare-status', '^Saved “3.2 against 3.1”');

    await page.reload({ waitUntil: 'networkidle0' });
    await rows(3);
    await page.click('.saved-row--comparison [data-saved-action="open"]');
    await says('#compare-status', '^Comparison loaded from “3.2 against 3.1”');
    await chips(2);
    await ready();
    await page.$eval('#compare-settings', (d) => { d.open = true; });
    await page.click('[data-context="versions"]');
    await says('#compare-context-desc', 'Releases or builds');
    await ready();
    await page.click('#compare-save');
    await submitDetails();
    await says('#compare-status', '^Saved over “3.2 against 3.1”');
    let kept = (await saved()).entries.filter((e) => e.kind === 'comparison');
    assert.deepEqual(kept.map((e) => [e.summary.context, e.content]), [['versions', 2]]);

    await (await page.$('#compare-input')).uploadFile(reportFile);
    await chips(3);
    await ready();
    await page.click('#compare-save');
    await page.waitForSelector(DIALOG);
    assert.equal(await page.$(`${DIALOG} input[value="over"]`), null);
    await submitDetails('All three');
    await says('#compare-status', '^Saved “All three”');
    kept = (await saved()).entries.filter((e) => e.kind === 'comparison');
    assert.deepEqual(kept.map((e) => e.summary.reports).sort(), [2, 3]);
});

test('a result run again is compared with the one before it, from the queue and once saved', async () => {
    const columns = () => page.$$eval('#compare-reports .compare-report-meta', (list) => list.map((n) => n.textContent.replace(/ · .*/, '')));
    const compared = async () => {
        await says('#compare-status', 'and the result before it');
        return columns();
    };
    const run = async () => {
        await rows((await saved()).entries.length);
        await page.click('.saved-row:last-of-type [data-saved-action="rerun"]');
        await page.waitForSelector('.saved-rerun-dialog button');
        await page.click('.saved-rerun-dialog button');
        await says('#queue-status', '^Queued');
        await page.waitForSelector('.queue-session:first-of-type [data-queue-action="save"]:not([aria-disabled])', { timeout: 60000 });
    };
    const save = async (name) => {
        await page.click('.queue-session:first-of-type [data-queue-action="save"]');
        await submitDetails(name);
        await says('#queue-status', `^Saved “${name}”`);
    };
    await saveWorkflow('Checkout flow');
    await run();
    assert.equal(await page.$('.compare-previous'), null, 'nothing before the first');
    await save('Release 3.1');
    await run();
    await page.waitForSelector('.queue-session:first-of-type .compare-previous');
    await page.click('.queue-session:first-of-type .compare-previous');
    assert.equal((await compared())[0], 'Release 3.1');
    await page.click('#compare-clear');

    await page.click('#mode-queue');
    await save('Release 3.2');
    await rows(3);
    await page.click('.saved-row .compare-previous');
    assert.deepEqual(await compared(), ['Release 3.1', 'Release 3.2']);
    assert.equal(await page.$eval('[data-context="time"]', (b) => b.getAttribute('aria-pressed')), 'true');
});

test('results of the command-line runner are saved when asked, compared and run again', async () => {
    const work = path.join(temp, 'runner');
    fs.mkdirSync(work, { recursive: true });
    fs.writeFileSync(path.join(work, 'spec.json'), JSON.stringify({
        type: 'a11y-run-spec', specVersion: 1, url: siteUrl, scenarioName: 'Nightly',
        viewport: { width: 1111, height: 700 }, actions: [{ type: 'a11yScan', label: 'Fixture' }],
    }));
    const run = (args, savedDir = path.join(temp, 'saved')) => new Promise((resolve) => {
        let out = '';
        const child = spawn(process.execPath, [path.join(ROOT, 'src/cli/run-workflow.js'), 'spec.json', '--quiet', ...args], {
            cwd: work, env: { ...process.env, A11Y_SAVED_DIR: savedDir },
        });
        for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { out += chunk; });
        child.on('exit', (code) => resolve({ code, out }));
    });

    assert.equal((await run([])).code, 0);
    assert.equal((await saved()).entries.length, 0, 'off unless asked for');
    for (let i = 0; i < 2; i += 1) {
        const { code, out } = await run(['--save-project', 'Shop']);
        assert.equal(code, 0, out);
        assert.match(out, /Saved {6}“Nightly” in Shop/);
    }
    const blocked = path.join(work, 'spec.json');
    const refused = await run(['--save'], blocked);
    assert.equal(refused.code, 0, 'the run stands when it cannot be saved');
    assert.match(refused.out, /Warning: could not save/);

    assert.deepEqual(await rows(2), ['Nightly', 'Nightly']);
    assert.match(await page.$eval('.saved-row', (el) => el.textContent), /from the command line/);
    assert.equal((await page.$$('.saved-row .compare-previous')).length, 1);
    await page.click('.saved-row .compare-previous');
    await says('#compare-status', 'and the result before it');

    await rows(2);
    await page.click('.saved-row [data-saved-action="rerun"]');
    await page.waitForSelector('.saved-rerun-dialog button');
    await page.click('.saved-rerun-dialog button.secondary-button');
    await says('#statusRun', 'Its viewport, 1111 × 700, is not a preset');
    await rows(2);
    await page.click('.saved-row [data-saved-action="rerun"]');
    await page.waitForSelector('.saved-rerun-dialog button');
    await page.click('.saved-rerun-dialog button');
    await says('#queue-status', '^Queued');
    await page.waitForSelector('.queue-session:first-of-type [data-queue-action="save"]:not([aria-disabled])', { timeout: 60000 });
});
