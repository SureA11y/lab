'use strict';

// Real-Chrome test: the menu's links and the browser's history (tabs-ui.js).
//
// Not named *.test.js, so `npm test` does not need Chrome; run with
//   npm run test:dom

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const puppeteer = require('puppeteer');

const ROOT = path.resolve(__dirname, '..', '..');
const SAVED = path.join(os.tmpdir(), `lab-saved-${process.pid}`);
const QUEUE = `sections-spec-${process.pid}`;

function freePort() {
    return new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.unref();
        probe.on('error', reject);
        probe.listen(0, '127.0.0.1', () => {
            const { port } = probe.address();
            probe.close(() => resolve(port));
        });
    });
}

let server;
let base;
let browser;

before(async () => {
    const port = await freePort();
    server = spawn(process.execPath, ['server.js'], {
        cwd: ROOT,
        env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', A11Y_QUEUE_DIR: QUEUE, A11Y_SAVED_DIR: SAVED, A11Y_AGENT: '0' },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    base = `http://127.0.0.1:${port}`;
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('the server did not start')), 30000);
        server.stdout.on('data', (chunk) => {
            if (String(chunk).includes('listening on')) { clearTimeout(timer); resolve(); }
        });
        server.on('exit', (code) => { clearTimeout(timer); reject(new Error(`the server exited (${code})`)); });
    });
    browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
});

after(async () => {
    await browser?.close();
    if (server && server.exitCode === null) {
        server.removeAllListeners('exit');
        const exited = new Promise((resolve) => server.once('exit', resolve));
        server.kill();
        await exited;
    }
    fs.rmSync(path.join(ROOT, 'reports', QUEUE), { recursive: true, force: true });
    fs.rmSync(SAVED, { recursive: true, force: true });
});

async function open(address = '/') {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport({ width: 1280, height: 500 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + address, { waitUntil: 'networkidle0' });
    return { page, errors, context };
}

const current = (page) => page.$$eval('nav [aria-current]', (links) => links.map((a) => a.getAttribute('href')).join());
const shown = (page) => page.$$eval('main > section[id^="pane-"]', (panes) => panes.filter((p) => p.getClientRects().length).map((p) => p.id).join());
const arrives = (page, hash) => page.waitForFunction((h) => location.hash === h && document.querySelector('nav [aria-current]')?.getAttribute('href') === h, { timeout: 5000 }, hash);
const go = (page, by) => page.evaluate((n) => { history.go(n); }, by);
const scrollTop = (page) => page.evaluate(() => document.scrollingElement.scrollTop);

test('Back and Forward go through the sections, which keep what they hold', async () => {
    const { page, errors, context } = await open();
    assert.equal(await current(page), '#run');
    await page.type('#url-input', 'https://example.com/kept');
    await page.click('#mode-compare');
    await page.click('#mode-saved');
    assert.equal(await shown(page), 'pane-saved');
    assert.equal(await page.title(), 'Saved · surea11y scanner');

    await go(page, -1);
    await arrives(page, '#compare');
    assert.equal(await shown(page), 'pane-compare');
    assert.equal(await page.title(), 'Compare · surea11y scanner');
    await go(page, -1);
    await arrives(page, '#run');
    assert.equal(await page.$eval('#url-input', (el) => el.value), 'https://example.com/kept');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'mode-run', 'not the link of another section');
    await go(page, 2);
    await arrives(page, '#saved');
    assert.equal(await shown(page), 'pane-saved');
    assert.deepEqual(errors, []);
    await context.close();
});

test('Back returns to the place in the page, after the app changed section by itself', async () => {
    const { page, errors, context } = await open('/#queue');
    await page.evaluate(() => {
        document.querySelector('#pane-queue').style.paddingTop = '900px';
        document.querySelector('#pane-queue').style.paddingBottom = '900px';
        const button = [...document.querySelectorAll('#pane-queue button')].find((b) => /batch/i.test(b.textContent) && b.getClientRects().length);
        button.id = 'to-batch';
        button.scrollIntoView({ block: 'center' });
    });
    const top = await scrollTop(page);
    assert.ok(top > 300, `scrolled (${top})`);
    await page.click('#to-batch');
    await arrives(page, '#run');
    await page.click('#mode-compare');
    await go(page, -2);
    await arrives(page, '#queue');
    await page.waitForFunction((y) => Math.abs(document.scrollingElement.scrollTop - y) <= 1, { timeout: 5000 }, top);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'to-batch');
    assert.deepEqual(errors, []);
    await context.close();
});

test('with a dialog open, Back closes it and stays; the history is as it was', async () => {
    const { page, errors, context } = await open();
    await page.click('#mode-saved');
    await page.click('#mode-run');
    await page.click('#mode-queue');
    await go(page, -1);
    await arrives(page, '#run');
    const isOpen = () => page.$eval('#run-settings-dialog', (d) => d.open);
    for (const by of [-1, 1]) {
        await page.click('#run-settings-button');
        assert.equal(await isOpen(), true);
        await go(page, by);
        await page.waitForFunction(() => !document.querySelector('#run-settings-dialog').open, { timeout: 5000 });
        await arrives(page, '#run');
        assert.equal(await shown(page), 'pane-run');
    }
    await go(page, 1);
    await arrives(page, '#queue');
    await go(page, -2);
    await arrives(page, '#saved');
    assert.deepEqual(errors, []);
    await context.close();
});

test('an address opens its section, a reload stays in it, and another anchor is no section', async () => {
    const { page, errors, context } = await open('/#saved');
    assert.equal(await shown(page), 'pane-saved');
    await page.reload({ waitUntil: 'networkidle0' });
    assert.equal(await shown(page), 'pane-saved');
    await page.evaluate(() => { location.hash = '#compare'; });
    await arrives(page, '#compare');
    assert.equal(await shown(page), 'pane-compare');
    await go(page, -1);
    await arrives(page, '#saved');
    await page.goto(`${base}/#nothing`, { waitUntil: 'networkidle0' });
    assert.equal(await shown(page), 'pane-saved');
    assert.deepEqual(errors, []);
    await context.close();
});

test('the links are a menu, each a stop of the Tab key, and open in a tab of their own', async () => {
    const { page, errors, context } = await open('/#run');
    assert.deepEqual(await page.$$eval('nav[aria-label="Main"] li > a', (links) => links.map((a) => [a.getAttribute('href'), a.tabIndex])),
        [['#run', 0], ['#report', 0], ['#compare', 0], ['#queue', 0], ['#saved', 0]]);
    await page.focus('#mode-open');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await arrives(page, '#compare');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'mode-compare');

    const opened = new Promise((resolve) => browser.once('targetcreated', resolve));
    const key = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.down(key);
    await page.click('#mode-saved');
    await page.keyboard.up(key);
    const other = await (await opened).page();
    await other.bringToFront();
    await arrives(other, '#saved');
    assert.equal(await current(page), '#compare', 'this one stays');
    assert.deepEqual(errors, []);
    await context.close();
});
