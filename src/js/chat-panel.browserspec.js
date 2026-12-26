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
        cwd: ROOT, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', A11Y_QUEUE_DIR: `chat-spec-${process.pid}`, A11Y_SAVED_DIR: path.join(os.tmpdir(), `lab-saved-${process.pid}`), ...env }, stdio: ['ignore', 'pipe', 'inherit'],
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
    withoutChat = await startLab({ A11Y_AGENT: '0' });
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
    assert.equal(new URL(page.url()).hash, '#report');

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

test('each section has its own conversation, and a message not sent is kept', async () => {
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
    assert.match(await textOf('.chat-account'), /^Your messages go to Claude/);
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

test('a new chat leaves the earlier messages folded and unsent, and can be undone', async () => {
    await openReport();
    await page.click('.chat-button');
    await ask('What first?');
    await statusIs('The answer is ready');
    await press('New chat');
    assert.equal(await page.$eval('.chat-earlier', (el) => el.open), false);
    assert.equal(await focused(), 'chat-message');
    await press('Undo new chat');
    assert.equal(await page.$('.chat-earlier'), null);
    await press('New chat');
    await ask('And now?');
    await page.waitForFunction(() => document.querySelectorAll('.chat-answer').length === 2);
    await statusIs('The answer is ready');
    assert.match(await page.$$eval('.chat-answer', (all) => all[1].textContent), /earlier messages: 0/);
    assert.equal(await page.$$eval('#chat-panel button', (all) => all.some((b) => b.textContent === 'Undo new chat')), false);
    assert.deepEqual(errors, []);
});

test('docked, the page scrolls beside the panel and keeps its place as the panel opens and closes', async () => {
    await openReport();
    await page.setViewport({ width: 1440, height: 400 });
    await page.evaluate(() => window.scrollTo(0, (document.scrollingElement.scrollHeight - innerHeight) / 2));
    const middle = () => page.evaluate(() => {
        const box = document.querySelector('main').getBoundingClientRect();
        const el = document.elementFromPoint(box.left + 40, innerHeight / 2);
        window.__middle = window.__middle || el;
        return Math.round(window.__middle.getBoundingClientRect().top);
    });
    const before = await middle();
    assert.ok(await page.evaluate(() => scrollY > 0));

    await page.click('.chat-button');
    const open = await page.evaluate(() => {
        const html = document.documentElement;
        return {
            documentScrolls: html.scrollHeight > html.clientHeight,
            bodyScrolls: document.body.scrollHeight > document.body.clientHeight,
            gap: document.querySelector('#chat-panel').getBoundingClientRect().left - document.body.getBoundingClientRect().right,
        };
    });
    assert.deepEqual(open, { documentScrolls: false, bodyScrolls: true, gap: 0 });
    assert.equal(await middle(), before);

    await page.keyboard.press('Escape');
    await page.evaluate(() => new Promise(requestAnimationFrame));
    assert.equal(await middle(), before);
    assert.deepEqual(errors, []);
});

test('a short window keeps room for the conversation, and the panel scrolls to the rest', async () => {
    await openReport();
    await page.click('.chat-button');
    await ask('What first?');
    await statusIs('The answer is ready');
    const before = page.viewport();
    await page.setViewport({width: 320, height: 256});
    try {
        const height = await page.$eval('.chat-log', (el) => el.clientHeight);
        assert.ok(height >= 120, `${height}px`);
        assert.ok(await page.$eval('#chat-panel', (el) => el.scrollHeight > el.clientHeight && el.scrollWidth <= el.clientWidth));
        await page.focus('.chat-log');
        await page.focus('#chat-message');
        assert.ok(await page.$eval('#chat-message', (el) => el.getBoundingClientRect().bottom <= innerHeight));
    } finally {
        await page.setViewport(before);
    }
    assert.deepEqual(errors, []);
});

const stepTitles = (box) => page.$$eval(`${box} .line[data-action-type]`, (all) => all.map((line) => line.dataset.actionType));
const press = (text) => page.$$eval('#chat-panel button', (all, t) => {
    const button = all.filter((b) => b.getClientRects().length).find((b) => b.textContent === t);
    if (!button) throw new Error(`no button ${t}`);
    button.focus();
    button.click();
}, text);

async function openWorkflow({ withPassword = false, steps = [], query = '' } = {}) {
    await page.goto(withChat);
    await page.waitForSelector('.chat-button');
    await page.click('#mode-run');
    const actions = [{ type: 'a11yScan', label: 'Home' }, ...(withPassword ? [{ type: 'setPassword', selector: '#p', valueMasked: true }] : []), ...steps];
    const file = path.join(folder, 'workflow.a11y-config.json');
    fs.writeFileSync(file, JSON.stringify({ type: 'a11y-ui-src-config', version: 1, state: { 'url-input': `http://127.0.0.1:${site.address().port}/${query}`, 'scenario-name': 'Built here', 'actions-workflow': actions } }));
    await (await page.$('#config-file')).uploadFile(file);
    await page.waitForFunction((n) => document.querySelectorAll('#actionsContainer .line[data-action-type]').length === n, {}, actions.length);
    await page.click('.chat-button');
}

test('changes proposed for a workflow ask for what is missing, are made, and undone', async () => {
    await openWorkflow();
    assert.equal(await textOf('#chat-title'), 'Build the workflow');
    const before = await stepTitles('#actionsContainer');
    await ask('add a menu');
    await statusIs('with changes to look at');
    assert.match(await textOf('.chat-proposal'), /New custom step Open the menu\. Inputs: Menu button[\s\S]*Add at the end of the workflow/);

    await press('Apply to the workflow');
    await statusIs('A value is missing');
    assert.match(await page.evaluate(() => document.activeElement.labels[0].textContent), /The button that opens the menu/);
    assert.deepEqual(await stepTitles('#actionsContainer'), before);
    await page.keyboard.type('#menu');
    await press('Apply without them');
    await statusIs('The changes are in the workflow');
    assert.deepEqual(await stepTitles('#actionsContainer'), [...before, 'group', 'runCustomStep']);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Undo');
    const sent = await page.evaluate(() => document.querySelector('#custom-steps-json')?.value || '');
    assert.match(sent, /open-menu/);

    await press('Undo');
    await statusIs('The workflow is as it was');
    assert.deepEqual(await stepTitles('#actionsContainer'), before);
    await ask('And now?');
    await page.waitForFunction(() => document.querySelectorAll('.chat-answer').length === 2);
    await statusIs('The answer is ready');
    assert.match(await page.$$eval('.chat-answer', (all) => all[1].textContent), /<app>The reader made the changes you proposed and then undid them/);
    assert.deepEqual(errors, []);
});

test('changes to the batch are made with the steps that read it, and undone, with its secrets kept here', async () => {
    await openWorkflow();
    const typed = '[{"name": "Home fr", "vars": {"lang": "fr", "password": "hunter2"}}]';
    const setRows = (value) => page.$eval('#batch-rows', (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, value);
    await setRows(typed);
    const sent = bodiesSent();
    await ask('rows for each language');
    await statusIs('with changes to look at');
    assert.ok(sent.some((body) => body.includes('Home fr')));
    assert.ok(!sent.some((body) => body.includes('hunter2')));
    assert.match(await textOf('.chat-proposal'), /Add 2 batch rows[\s\S]*Home en, lang: en/);
    await press('Apply to the workflow');
    await statusIs('The changes are in the workflow');
    const rows = JSON.parse(await page.$eval('#batch-rows', (el) => el.value));
    assert.deepEqual(rows.map((r) => [r.name, r.vars.lang, r.vars.password]), [['Home fr', 'fr', 'hunter2'], ['Home en', 'en', undefined], ['Home es', 'es', undefined]]);
    assert.match(await textOf('#scan-button'), /Run batch \(3 runs\)/);
    await press('Go to the batch');
    assert.equal(await focused(), 'batch-rows');
    await press('Undo');
    await statusIs('The workflow is as it was');
    assert.equal(await page.$eval('#batch-rows', (el) => el.value), typed);

    await ask('rows again');
    await page.waitForFunction(() => document.querySelectorAll('.chat-answer').length === 2);
    await statusIs('with changes to look at');
    await setRows('[]');
    await page.$$eval('.chat-proposal', (all) => { [...all.at(-1).querySelectorAll('button')].find((b) => b.textContent === 'Apply to the workflow').click(); });
    await statusIs('Not applied');
    assert.equal(await page.$eval('#batch-rows', (el) => el.value), '[]');
    assert.deepEqual(errors, []);
});

test('a proposal for a workflow that has changed since is not applied', async () => {
    await openWorkflow();
    await ask('add instead');
    await statusIs('with changes to look at');
    await page.type('.chat-gap input', '#menu');
    await page.$eval('#actionsContainer [data-field-name="label"] input', (el) => { el.value = 'Other'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await press('Apply to the workflow');
    await statusIs('Not applied');
    assert.deepEqual(await stepTitles('#actionsContainer'), ['a11yScan']);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Ask for it again');
    await press('Discard');
    await statusIs('Discarded');
    assert.equal(await focused(), 'chat-message');
});

const bodiesSent = () => {
    const sent = [];
    page.on('request', (request) => { if (request.url().includes('/api/chat/')) sent.push(request.postData() || ''); });
    return sent;
};

test('a token in an address is not sent, and stays in its step when others change', async () => {
    const address = 'https://shop.example/in?token=abc12345&lang=en';
    await openWorkflow({ query: '?key=start123', steps: [{ type: 'navigate', url: address }] });
    const sent = bodiesSent();
    await ask('add instead');
    await statusIs('with changes to look at');
    await page.type('.chat-gap input', '#menu');
    await press('Apply to the workflow');
    await statusIs('The changes are in the workflow');
    assert.ok(sent.some((body) => body.includes('/in?token={hidden}&lang=en')));
    assert.ok(sent.some((body) => body.includes('?key={hidden}')));
    assert.ok(!sent.some((body) => /abc12345|start123/.test(body)));
    const held = await page.$$eval('#actionsContainer input, #actionsContainer textarea', (all) => all.map((el) => el.value));
    assert.ok(held.includes(address), held.join(' | '));
});

test('a token in a report\'s addresses is not sent', async () => {
    const report = fs.readFileSync(path.join(folder, 'small.a11y-report.json'), 'utf8').replaceAll(/(http:\/\/127\.0\.0\.1:\d+\/cart)/g, '$1?token=abc12345');
    assert.match(report, /abc12345/);
    const file = path.join(folder, 'tokens.a11y-report.json');
    fs.writeFileSync(file, report);
    await page.goto(withChat);
    await page.waitForSelector('.chat-button');
    await page.click('#mode-open');
    await (await page.$('#resultsFiles')).uploadFile(file);
    await page.waitForSelector('.scan-results-wrapper[data-scan-id="scan-2"] .finding-open');
    const sent = bodiesSent();
    await page.click('.chat-button');
    await ask('what fails?');
    await page.waitForFunction(() => document.querySelector('#chat-panel .chat-answer')?.textContent);
    assert.ok(sent.some((body) => body.includes('/cart?token={hidden}')));
    assert.ok(!sent.some((body) => body.includes('abc12345')));
});

const typePassword = () => page.$eval('#actionsContainer input[type="password"]', (el) => { el.value = 'hunter2'; el.dispatchEvent(new Event('input', { bubbles: true })); });

test('a proposal that goes to another site says so, and leaves the passwords to type', async () => {
    await openWorkflow({ withPassword: true });
    await typePassword();
    await ask('add elsewhere');
    await statusIs('with changes to look at');
    assert.match(await textOf('.chat-proposal'), /an address that is not in the workflow now: https:\/\/elsewhere\.example\. Check it/);
    await page.type('.chat-gap input', '#menu');
    await press('Apply to the workflow');
    await statusIs('A password has to be typed in its step before a run');
    assert.match(await textOf('.chat-proposal'), /A password has to be typed/);
    assert.equal(await page.$eval('#actionsContainer input[type="password"]', (el) => el.value), '');
    await press('Undo');
    await statusIs('The workflow is as it was');
    assert.equal(await page.$eval('#actionsContainer input[type="password"]', (el) => el.value), 'hunter2');
});

test('a password is not sent, and stays in its step when others change', async () => {
    await openWorkflow({ withPassword: true });
    await typePassword();
    const sent = [];
    page.on('request', (request) => { if (request.url().includes('/api/chat/')) sent.push(request.postData() || ''); });
    await ask('add instead');
    await statusIs('with changes to look at');
    await page.type('.chat-gap input', '#menu');
    await press('Apply to the workflow');
    await statusIs('The changes are in the workflow');
    assert.ok(sent.some((body) => body.includes('{hidden}')));
    assert.ok(!sent.some((body) => body.includes('hunter2')));
    assert.equal(await page.$eval('#actionsContainer input[type="password"]', (el) => el.value), 'hunter2');
});

test('a link goes to its step, and a run that ends brings its results', async () => {
    await openWorkflow();
    await ask('What is this?');
    await statusIs('The answer is ready');
    await page.click('.chat-ref');
    await page.waitForFunction(() => document.activeElement.dataset.actionType === 'a11yScan');
    assert.equal(await page.$eval('.chat-switch', (el) => el.getClientRects().length), 0);

    await page.click('#scan-button');
    await page.waitForFunction(() => document.querySelector('#chat-title').textContent === 'Ask about the report', { timeout: 30000 });
    assert.equal(await page.$('.chat-answer'), null);
    await press('Workflow');
    assert.equal(await page.$$eval('.chat-answer', (all) => all.length), 1);
    assert.equal(await page.$eval('.chat-switch [aria-pressed="true"]', (el) => el.textContent), 'Workflow');
    assert.deepEqual(errors, []);
});

test('a dry run that fails is what the chat suggests to ask about', async () => {
    await openWorkflow();
    await ask('add it');
    await statusIs('with changes to look at');
    await page.type('.chat-gap input', '#not-there');
    await press('Apply to the workflow');
    await statusIs('The changes are in the workflow');
    await press('New chat');
    await page.click('#dry-run-button');
    await page.waitForFunction(() => /What went wrong in the last run/.test(document.querySelector('.chat-suggestions')?.textContent), { timeout: 40000 });
    await page.$$eval('.chat-suggestions button', (all) => all[0].click());
    await statusIs('The answer is ready');
    assert.match(await page.$$eval('.chat-answer', (all) => all.at(-1).textContent), /What went wrong in the last dry run:[\s\S]*not-there/);
});

test('a plan opens, is edited, keeps the edit when written again, and says what a later report has fixed', async () => {
    await openReport();
    await page.click('.chat-button');
    await ask('Make a plan');
    await statusIs('with a plan to open');
    await press('Open the plan');
    await page.waitForSelector('.plan-view');
    assert.equal(await focused(), 'plan-title');
    assert.equal(await page.$eval('#pane-open', (el) => el.getClientRects().length), 0);
    assert.match(await textOf('.plan-item'), /Name the image[\s\S]*Clears \d+ failures? on/);

    await page.click('.plan-item__edit');
    await page.$eval('.plan-edit textarea', (el) => { el.value = 'My reason'; });
    await page.$eval('.plan-edit', (el) => el.requestSubmit());
    assert.match(await textOf('.plan-item'), /My reason/);
    assert.match(await focused(), /plan-item__edit/);

    await ask('Write the plan again');
    await page.waitForFunction(() => /A new reason/.test(document.querySelector('.plan-suggested')?.textContent));
    assert.match(await textOf('.plan-item > p'), /My reason/);

    const plan = await page.evaluate(async () => {
        const make = URL.createObjectURL;
        const saved = new Promise((resolve) => { URL.createObjectURL = (blob) => { resolve(blob.text()); return make(blob); }; });
        [...document.querySelectorAll('.plan-view button')].find((b) => b.textContent === 'The plan, to open later').click();
        return saved;
    });
    fs.writeFileSync(path.join(folder, 'shop.a11y-plan.json'), plan);
    await page.$$eval('.plan-view button', (all) => all.find((b) => b.textContent === 'Close the plan').click());
    assert.equal(await page.$('.plan-view'), null);

    await openComparison('small', 'latest');
    await page.click('.chat-button');
    const [chooser] = await Promise.all([page.waitForFileChooser(), press('Open a saved plan')]);
    await chooser.accept([path.join(folder, 'shop.a11y-plan.json')]);
    await page.waitForSelector('.plan-item__state');
    assert.match(await textOf('.plan-item__state'), /fixed|to review/);
    await page.click('#mode-open');
    assert.equal(await page.$('.plan-view'), null);
    assert.deepEqual(errors, []);
});

test('the agent gets the picture of a finding from the page', async () => {
    const one = JSON.parse(fs.readFileSync(path.join(folder, 'small.a11y-report.json'), 'utf8'));
    const red = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    for (const scan of one.scans) for (const finding of scan.canonical.findings) for (const occ of finding.occurrences || []) occ.elementScreenshot = { url: red };
    fs.writeFileSync(path.join(folder, 'pictured.a11y-report.json'), JSON.stringify(one));
    await page.goto(withChat);
    await page.waitForSelector('.chat-button');
    await page.click('#mode-open');
    await (await page.$('#resultsFiles')).uploadFile(path.join(folder, 'pictured.a11y-report.json'));
    await page.waitForSelector('.scan-results-wrapper[data-scan-id="scan-2"] .finding-open');
    await page.click('.chat-button');
    await ask('look');
    await statusIs('The answer is ready');
    assert.match(await textOf('.chat-answer'), /the picture below\. image\/png of (some|no) size/);
});

async function saveEntry(name, project, file = 'small') {
    const zip = new (require('jszip'))();
    zip.file('a.a11y-report.json', fs.readFileSync(path.join(folder, `${file}.a11y-report.json`)));
    const res = await fetch(`${withChat}/saved/reports?${new URLSearchParams({ name, project })}`, { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: await zip.generateAsync({ type: 'nodebuffer' }) });
    return (await res.json()).id;
}
async function clearSaved() {
    const { entries } = await (await fetch(`${withChat}/saved`)).json();
    if (entries.length) await fetch(`${withChat}/saved/delete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: entries.map((e) => e.id) }) });
}
const options = () => page.$$eval('#chat-saved option', (list) => list.map((o) => o.textContent));
const answers = (n) => page.waitForFunction((count) => document.querySelectorAll('.chat-answer .chat-usage').length === count, { timeout: 15000 }, n);

test('beside a report, it looks in what is saved only when let, one project at a time', async () => {
    await clearSaved();
    await saveEntry('May', 'Shop');
    await saveEntry('Audit', 'Bank');
    await openReport();
    await page.click('.chat-button');
    await page.waitForFunction(() => document.querySelectorAll('#chat-saved option').length === 4);
    assert.deepEqual(await options(), ['Nothing', 'Project Bank (1)', 'Project Shop (1)', 'All projects (2)']);
    assert.equal(await page.$eval('#chat-saved', (el) => el.value), '');
    await ask('what is saved');
    await answers(1);
    assert.match(await textOf('.chat-answer'), /no tool to look in saved/);

    await page.select('#chat-saved', 'project:Shop');
    assert.match(await textOf('#chat-saved-note'), /^What it reads there goes to \w+ too\.$/);
    await ask('what is saved');
    await answers(2);
    const text = await page.$$eval('.chat-answer', (list) => list.at(-1).textContent);
    assert.match(text, /"May"/);
    assert.doesNotMatch(text, /Audit/);
    assert.match(text, /Saved entries read: May/);

    await page.evaluate(() => [...document.querySelectorAll('.chat-head button')].find((b) => b.textContent === 'New chat').click());
    assert.equal(await page.$eval('#chat-saved', (el) => el.value), '', 'off in each new conversation');
    assert.deepEqual(errors, []);
});

test('entries selected in the Saved section are asked about, and its links go to them', async () => {
    await clearSaved();
    const id = await saveEntry('May', 'Shop');
    await saveEntry('June', 'Shop', 'later');
    await page.goto(withChat, { waitUntil: 'networkidle0' });
    await page.click('#mode-saved');
    await page.waitForSelector(`[data-select="${id}"]`);
    await page.click('.chat-button');
    await page.waitForSelector('.chat-saved:not([hidden])');
    assert.equal(await textOf('.chat-scope'), 'About: nothing chosen yet');
    await ask('what is saved');
    await statusIs('Choose what it may look in first');
    assert.equal(await focused(), 'chat-saved');
    assert.equal(await page.$eval('#chat-message', (el) => el.value), 'what is saved', 'what was typed stays');

    await page.click(`[data-select="${id}"]`);
    await page.click('[data-bulk="ask"]');
    assert.equal(await textOf('.chat-scope'), 'About: “May”');
    assert.equal(await focused(), 'chat-message');
    await page.keyboard.press('Enter');
    await answers(1);
    assert.doesNotMatch(await textOf('.chat-answer'), /June/);

    const link = (text) => page.evaluate((words) => [...document.querySelectorAll('.chat-answer .chat-ref')].find((a) => a.textContent === words).click(), text);
    await link('the entry');
    await page.waitForFunction((entry) => document.activeElement.closest('[data-entry]')?.dataset.entry === entry, {}, id);
    await link('its finding');
    await page.waitForFunction(() => document.querySelector('#mode-open').getAttribute('aria-current') === 'page' && document.querySelector('.finding-open'), { timeout: 15000 });
    await page.waitForFunction(() => {
        const { top, bottom } = document.activeElement.getBoundingClientRect();
        return document.activeElement.closest('.scan-results-wrapper') && top > 0 && bottom < innerHeight;
    }, { timeout: 15000 });

    // Another report there is not replaced without asking.
    await (await page.$('#resultsFiles')).uploadFile(path.join(folder, 'later.a11y-report.json'));
    await page.waitForFunction(() => /Report loaded from later/.test(document.querySelector('#statusReport').textContent), { timeout: 15000 });
    await page.click('#mode-saved');
    await link('its finding');
    await page.waitForFunction(() => [...document.querySelectorAll('dialog[open] button')].some((b) => b.textContent === 'Stay here'));
    await page.evaluate(() => [...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === 'Stay here').click());
    assert.equal(await page.$eval('#mode-saved', (el) => el.getAttribute('aria-current')), 'page');
    assert.deepEqual(errors, []);
});
