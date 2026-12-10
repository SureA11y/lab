'use strict';

// Real-Chrome checks for how long a step waits after a click. Each case is
// timed, because the bug they guard against was time: a click that does not
// navigate (a toggle, a menu, a theme switch) used to wait out the whole
// navigation timeout, 8 s, before the next step ran; and a click that loads a
// new document returned as soon as its address changed, before the load the
// step had asked for.
//
// Run with `npm run test:dom`. Requires a working Chrome install (via Puppeteer).

const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const puppeteer = require('puppeteer');

const { waitForPossibleNavigation } = require('./nav');
const { createWorkflowContext, applyActions } = require('../workflow-engine');

const HOME = `<!doctype html><title>home</title>
<button id="toggle" onclick="document.body.classList.toggle('dark')">Theme</button>
<a id="hash" href="#/route">route</a>
<a id="slow" href="/slow">slow page</a>
<button id="late" onclick="setTimeout(() => history.pushState({}, '', '/later'), 300)">late route</button>
<div id="panels">
  <details><summary>One</summary>1</details>
  <details><summary>Two</summary>2</details>
  <details><summary>Three</summary>3</details>
</div>`;

let server;
let base;
let browser;
let page;

before(async () => {
    server = http.createServer((req, res) => {
        res.setHeader('content-type', 'text/html');
        // Answers late, then holds its load event on an image, so "the address
        // changed" and "the page has loaded" are half a second apart.
        if (req.url === '/slow') {
            setTimeout(() => res.end('<!doctype html><title>slow</title><img src="/img">loaded'), 1200);
            return;
        }
        if (req.url === '/img') {
            setTimeout(() => res.end(''), 500);
            return;
        }
        res.end(HOME);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}/`;
    try {
        browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    } catch (e) {
        throw new Error(
            'nav.browserspec.js requires a working Chrome install (via Puppeteer) and could not launch one.\n'
            + `Original error: ${e && e.message ? e.message : e}`
        );
    }
});

after(async () => {
    if (browser) await browser.close().catch(() => {});
    if (server) await new Promise((resolve) => server.close(resolve));
});

beforeEach(async () => {
    page = await browser.newPage();
    await page.goto(base, { waitUntil: 'load' });
});

afterEach(async () => {
    if (page) await page.close().catch(() => {});
});

async function timedClick(selector) {
    const t0 = Date.now();
    const navigated = await waitForPossibleNavigation(page, page.url(), {
        waitUntil: 'load',
        timeout: 8000,
        trigger: () => page.click(selector),
    });
    return { navigated, ms: Date.now() - t0 };
}

describe('waitForPossibleNavigation in Chrome', () => {
    test('a click that does not navigate is done after the grace period, not the timeout', async () => {
        const { navigated, ms } = await timedClick('#toggle');
        assert.equal(navigated, false);
        assert.ok(ms < 2500, `took ${ms}ms; the timeout was 8000ms`);
        assert.equal(await page.evaluate(() => document.body.classList.contains('dark')), true, 'and the click happened');
    });

    test('a client-side route is done as soon as the address changes', async () => {
        const { navigated, ms } = await timedClick('#hash');
        assert.equal(navigated, true);
        assert.ok(ms < 1000, `took ${ms}ms`);
    });

    test('a route that changes the address shortly after the click is still caught', async () => {
        const { navigated } = await timedClick('#late');
        assert.equal(navigated, true);
        assert.equal(await page.evaluate(() => location.pathname), '/later');
    });

    test('a link to a slow page is waited for until that page has loaded', async () => {
        const { navigated, ms } = await timedClick('#slow');
        assert.equal(navigated, true);
        assert.ok(ms >= 1500, `took ${ms}ms: it returned before the image held up the load`);
        assert.equal(await page.evaluate(() => document.readyState), 'complete');
        assert.equal(await page.title(), 'slow');
    });
});

describe('forEachElement in Chrome', () => {
    test('a loop whose targets are used up ends without waiting out its timeout', async () => {
        const ctx = createWorkflowContext({ postStepDelayMs: 0 });
        const t0 = Date.now();
        await applyActions(page, [{
            type: 'forEachElement',
            // Each click takes its target out of the selector, which is what
            // dynamic mode is for: it looks for the next unvisited match.
            targetSelector: '#panels > details:not([open]) > summary',
            dynamic: true,
            timeout: 10000,
            actions: [{ type: 'click', selector: ':ctx', timeout: 10000 }],
        }], [], 0, ctx);
        const ms = Date.now() - t0;

        assert.equal(await page.$$eval('#panels > details[open]', (els) => els.length), 3, 'every panel was opened');
        // Three clicks at about a second each, then the closing check: about
        // 5 s, where it used to be the same plus the 10 s timeout.
        assert.ok(ms < 9000, `took ${ms}ms`);
    });
});

// Chrome tried https://wdyc.ch/ for http://wdyc.ch/ (HTTPS-First) and, when
// the https one was slow to answer, showed its "connection is not secure"
// page: the run failed with net::ERR_BLOCKED_BY_CLIENT. Here a public-looking
// name points at a local http server, and its https port at a socket that
// accepts and never answers, so the https try always times out.
describe('an http address whose https form does not answer', () => {
    const net = require('net');
    const { gotoPage } = require('./nav');
    const { BROWSER_ARGS, launchArgs } = require('../../server-side/a11y-runner');

    const HOST = 'lab-https-first-check.ch';
    let web;
    let silent;
    const held = [];
    let rules;

    before(async () => {
        web = http.createServer((req, res) => {
            res.setHeader('content-type', 'text/html');
            res.end('<!doctype html><title>plain http</title>loaded');
        });
        silent = net.createServer((socket) => { held.push(socket); });
        await new Promise((resolve) => web.listen(0, '127.0.0.1', resolve));
        await new Promise((resolve) => silent.listen(0, '127.0.0.1', resolve));
        rules = `--host-resolver-rules=MAP ${HOST}:80 127.0.0.1:${web.address().port}, `
            + `MAP ${HOST}:443 127.0.0.1:${silent.address().port}`;
    });

    after(async () => {
        for (const s of held) s.destroy();
        await new Promise((resolve) => silent.close(resolve));
        await new Promise((resolve) => web.close(resolve));
    });

    async function open(args) {
        const b = await puppeteer.launch({ headless: 'new', args: [...args, rules] });
        try {
            const p = await b.newPage();
            const t0 = Date.now();
            const outcome = await gotoPage(p, `http://${HOST}/`, { waitUntil: 'load', timeout: 20000 })
                .then(() => ({ ok: true }), (err) => ({ err }));
            return { ...outcome, ms: Date.now() - t0, title: outcome.ok ? await p.title() : null };
        } finally {
            await b.close();
        }
    }

    test('the lab\'s browser opens the http address it was given, without trying https first', async () => {
        const got = await open(BROWSER_ARGS);
        assert.equal(got.err, undefined, got.err && got.err.message);
        assert.equal(got.title, 'plain http');
        assert.ok(got.ms < 2500, `took ${got.ms}ms: an https try was waited out`);
    });

    // The run setting httpsFirst: Chrome's own behaviour, back.
    test('a run that leaves HTTPS-First on (httpsFirst) fails there, and the error says what blocked the page', async () => {
        const got = await open(launchArgs({ httpsFirst: true }));
        assert.ok(got.err, 'Chrome showed its warning page');
        assert.match(got.err.message, /net::ERR_BLOCKED_BY_CLIENT/);
        assert.match(got.err.message, new RegExp(`Chrome tried https://${HOST.replace(/\./g, '\\.')}/, the https form of the address`));
        assert.match(got.err.message, /HTTPS-First/);
        assert.match(got.err.message, /Plain http addresses to Try https first \(httpsFirst\)/);
    });
});
