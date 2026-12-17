'use strict';

// Real-Chrome test: the report chat in the app, with a stand-in for the
// agent's command (src/test-support/agent-command.js). Run with
//   npm run test:dom

const { test, before, after, beforeEach } = require('node:test');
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
const PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop</title></head>'
    + '<body><main><h1>Shop</h1><img src="data:," width="90" height="90"></main></body></html>';

const LATER = PAGE.replace('<img', '<button type="button"></button><img alt="Bag"');

let release = 1;
let folder;
let site;
let browser;
let page;
let errors;
const servers = [];

function freePort() {
    return new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.on('error', reject);
        probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
    });
}

async function startLab(env) {
    const port = await freePort();
    const server = spawn(process.execPath, ['server.js'], {
        cwd: ROOT, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', A11Y_QUEUE_DIR: `chat-spec-${process.pid}`, ...env }, stdio: ['ignore', 'pipe', 'inherit'],
    });
    servers.push(server);
    await new Promise((resolve, reject) => {
        server.stdout.on('data', (chunk) => { if (String(chunk).includes('listening on')) resolve(); });
        server.on('exit', (code) => reject(new Error(`the server exited (${code})`)));
    });
    return `http://127.0.0.1:${port}`;
}

let withChat;
let withoutChat;
before(async () => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-spec-'));
    site = http.createServer((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(release === 1 ? PAGE : LATER); });
    await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${site.address().port}/`;
    const run = async () => (await executeWorkflowRun({
        url, scenarioName: 'Small shop',
        actions: [{ type: 'a11yScan', label: 'Home', screenshotView: false }, { type: 'navigate', url: `${url}cart` }, { type: 'a11yScan', label: 'Cart', screenshotView: false }],
    })).payload;
    for (const name of ['small', 'later', 'latest']) {
        fs.writeFileSync(path.join(folder, `${name}.a11y-report.json`), JSON.stringify(await run()));
        release = 2;
    }
    withChat = await startLab({ A11Y_AGENT: '1', A11Y_AGENT_DIR: folder, XDG_CONFIG_HOME: folder, APPDATA: folder, A11Y_AGENT_CLAUDE: path.join(ROOT, 'src', 'test-support', 'agent-command.js') });
    withoutChat = await startLab({ A11Y_AGENT: '' });
    browser = await puppeteer.launch();
});
after(async () => {
    await browser?.close();
    await closeBrowser();
    site?.close();
    servers.forEach((s) => s.kill());
    fs.rmSync(folder, { recursive: true, force: true });
    fs.rmSync(path.join(ROOT, 'reports', `chat-spec-${process.pid}`), { recursive: true, force: true });
});

beforeEach(async () => {
    await page?.close();
    page = await browser.newPage();
    errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewport({ width: 1440, height: 900 });
});

const textOf = (selector) => page.$eval(selector, (el) => el.textContent);
const focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.className);
const statusIs = (text) => page.waitForFunction((t) => document.querySelector('#chat-panel [role="status"]').textContent.includes(t), { timeout: 15000 }, text);

async function openReport() {
    await page.goto(withChat);
    await page.waitForSelector('.chat-button');
    await page.click('#mode-open');
    await (await page.$('#resultsFiles')).uploadFile(path.join(folder, 'small.a11y-report.json'));
    await page.waitForSelector('.scan-results-wrapper[data-scan-id="scan-2"] .finding-open');
}

async function openComparison(...names) {
    await page.goto(withChat);
    await page.waitForSelector('.chat-button');
    await page.click('#mode-compare');
    await (await page.$('#compare-input')).uploadFile(...names.map((name) => path.join(folder, `${name}.a11y-report.json`)));
    await page.waitForSelector(names.length > 2 ? '.dash-grid' : '.diff-row');
}

async function ask(text) {
    await page.type('#chat-message', text);
    await page.keyboard.press('Enter');
}

test('with the chat off there is no button', async () => {
    await page.goto(withoutChat, { waitUntil: 'networkidle0' });
    assert.equal(await page.$('.chat-button'), null);
    assert.deepEqual(errors, []);
});

test('it opens on the report in view, takes the focus and gives it back', async () => {
    await openReport();
    await page.click('.chat-button');
    assert.equal(await textOf('.chat-scope'), 'About: Small shop, 2 scans');
    assert.equal(await focused(), 'chat-message');
    assert.match(await textOf('.chat-account'), /reader@example\.com/);
    await page.keyboard.press('Escape');
    assert.match(await focused(), /chat-button/);
    assert.equal(await page.$eval('#chat-panel', (el) => el.hidden), true);
});

test('an answer is drawn as text, and its link goes to the finding', async () => {
    await openReport();
    await page.click('.chat-button');
    await ask('What first?');
    await statusIs('The answer is ready');
    assert.equal(await page.$('.chat-answer img'), null);
    assert.match(await textOf('.chat-answer'), /<img src=x onerror=alert\(1\)>/);
    await page.click('.chat-ref');
    await page.waitForSelector('.is-pointed-at');
    assert.equal(await page.evaluate(() => document.activeElement.closest('.scan-results-wrapper')?.dataset.scanId), 'scan-1');
    assert.equal(new URL(page.url()).hash, '');

    await ask('And then?');
    await page.waitForFunction(() => document.querySelectorAll('.chat-answer').length === 2);
    await statusIs('The answer is ready');
    assert.match(await page.$$eval('.chat-answer', (all) => all[1].textContent), /earlier messages: 1/);
    assert.deepEqual(errors, []);
});

test('a scan left out of the report is left out of the answer', async () => {
    await openReport();
    await page.$eval('[data-scan-action="toggle"][data-scan-id="scan-1"]', (el) => el.click());
    await page.click('.chat-button');
    assert.equal(await textOf('.chat-scope'), 'About: Small shop, 1 scan');
    await ask('What first?');
    await statusIs('The answer is ready');
    await page.click('.chat-ref');
    await page.waitForSelector('.is-pointed-at');
    assert.equal(await page.evaluate(() => document.activeElement.closest('.scan-results-wrapper')?.dataset.scanId), 'scan-2');
});

test('it can be stopped, and says when there is no answer', async () => {
    await openReport();
    await page.click('.chat-button');
    await ask('wait');
    await page.waitForFunction(() => /It starts/.test(document.querySelector('.chat-answer')?.textContent));
    await page.$$eval('#chat-panel button', (all) => all.find((b) => b.textContent === 'Stop').click());
    await statusIs('Stopped');
    assert.match(await textOf('.chat-answer'), /It starts/);
    await ask('fail');
    await statusIs('The plan has reached its limit');
});

test('each tab has its own conversation, and a message not sent is kept', async () => {
    await openReport();
    await page.click('.chat-button');
    await page.type('#chat-message', 'half a mess');
    await page.click('#mode-compare');
    assert.match(await textOf('.chat-scope'), /nothing in view/);
    assert.equal(await page.$eval('#chat-message', (el) => el.disabled), true);
    await page.click('#mode-open');
    assert.equal(await page.$eval('#chat-message', (el) => el.value), 'half a mess');
});

test('the settings choose the effort, and an agent not signed in does not take over', async () => {
    await openReport();
    assert.equal(await page.$('.chat-settings-button:not(.chat-panel *)'), null);
    await page.click('.chat-button');
    await page.click('.chat-settings-button');
    await page.waitForFunction(() => /reader@example\.com/.test(document.querySelector('#chat-settings-account')?.textContent));
    assert.match(await textOf('.chat-settings'), /What is in view: its outline.*about [\d,]+ tokens/);
    await page.select('#chat-settings-effort', 'low');
    await page.waitForFunction(() => document.querySelector('.chat-settings__status').textContent === 'Saved.');
    await page.click('.chat-settings input[value="chatgpt"]');
    await page.waitForFunction(() => /Claude answers until then/.test(document.querySelector('#chat-settings-account').textContent));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.chat-settings'));
    assert.match(await focused(), /chat-settings-button/);
    assert.match(await textOf('.chat-account'), /^Claude/);
    await ask('What first?');
    await statusIs('The answer is ready');
    assert.match(await textOf('.chat-answer'), /effort: low/);
    assert.match(await textOf('.chat-usage'), /^Read 2,000 tokens \(1,500 reused\), wrote 80 · 1 step, \d+ s$/);
    assert.deepEqual(errors, []);
});

test('on a narrow window it covers the page, which is out of reach until it closes', async () => {
    await openReport();
    await page.setViewport({ width: 390, height: 800 });
    await page.click('.chat-button');
    assert.equal(await page.$eval('main', (el) => el.inert), true);
    await ask('What first?');
    await statusIs('The answer is ready');
    await page.click('.chat-ref');
    await page.waitForSelector('.is-pointed-at');
    assert.equal(await page.$eval('main', (el) => el.inert), false);
    assert.equal(await page.$eval('#chat-panel', (el) => el.hidden), true);
    assert.equal(await page.evaluate(() => document.activeElement.closest('.scan-results-wrapper')?.dataset.scanId), 'scan-1');
});

test('docked in a small window, the findings keep room for their description', async () => {
    await openReport();
    await page.setViewport({ width: 1280, height: 800 });
    await page.click('.chat-button');
    const room = await page.evaluate(() => ({
        description: document.querySelector('.scan-results-wrapper .issue-rule').closest('td').clientWidth,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
    }));
    assert.ok(room.description > 200, `the description has ${room.description}px`);
    assert.ok(room.overflow <= 0);
});

test('two reports compared: it is about the comparison, and a link opens the element in it', async () => {
    await openComparison('small', 'later');
    await page.click('.chat-button');
    assert.match(await textOf('.chat-scope'), /^About: .*, 2 reports$/);
    assert.equal(await textOf('#chat-title'), 'Ask about the comparison');
    assert.match(await textOf('.chat-suggestions'), /What got better, and what got worse\?/);
    await ask('What changed?');
    await statusIs('The answer is ready');
    await page.click('.chat-ref');
    await page.waitForSelector('.pane.active .diff-row[open] .occ-item.is-pointed-at');
    assert.equal(await page.evaluate(() => document.activeElement.matches('.diff-row > summary')), true);
    assert.deepEqual(errors, []);
});

test('three reports compared: a link goes to the rule, filtered out or not', async () => {
    await openComparison('small', 'later', 'latest');
    await page.click('.chat-button');
    assert.match(await textOf('.chat-scope'), /, 3 reports$/);
    await ask('What changed?');
    await statusIs('The answer is ready');
    await page.$eval('.dash-grid tbody', (body) => { for (const row of body.rows) row.hidden = true; });
    await page.click('.chat-ref');
    await page.waitForSelector('.dash-grid tr.is-pointed-at:not([hidden])');
    assert.deepEqual(errors, []);
});

test('variants are asked about as variants, in the same conversation', async () => {
    await openComparison('small', 'later');
    await page.click('.chat-button');
    await page.type('#chat-message', 'half');
    await page.$eval('.ctx-opt[data-context="variants"]', (el) => el.click());
    await page.waitForFunction(() => /What fails in every variant/.test(document.querySelector('.chat-suggestions').textContent));
    assert.equal(await page.$eval('#chat-message', (el) => el.value), 'half');
});

test('the queue has no chat, and leaving it brings back the one left open', async () => {
    await openReport();
    await page.click('.chat-button');
    const shown = () => page.evaluate(() => ['.chat-button', '#chat-panel'].map((s) => document.querySelector(s).getClientRects().length > 0));
    await page.click('#mode-queue');
    assert.deepEqual(await shown(), [false, false]);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('has-chat')), false);
    await page.click('#mode-open');
    assert.deepEqual(await shown(), [true, true]);
    await page.click('#mode-queue');
    await page.reload();
    await page.waitForSelector('.chat-button[hidden]');
    assert.deepEqual(await shown(), [false, false]);
});
