'use strict';

// Real-Chrome test: a forEachElement or crawl worker page starts as the run's
// page is (CSS from injectCss, sessionStorage, the run's page setup), and its
// requests are reported with the run's.
//
// Not named *.test.js, so `npm test` does not need Chrome; run with
//   npm run test:dom

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { executeWorkflowRun } = require('../../server-side/workflow-run');
const { closeBrowser } = require('../../server-side/a11y-runner');

const ITEMS = [0, 1, 2, 3];

// One document: each item button writes what its page has into #out.
const listPage = (acceptLanguage) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>List</title></head>
<body><main><h1>List</h1>
<button id="login" onclick="sessionStorage.setItem('token', 'abc')">Log in</button>
<div id="probe">probe</div>
<ul>${ITEMS.map((i) => `<li><button class="item" data-i="${i}">Item ${i}</button></li>`).join('')}</ul>
<p id="out"></p>
<script>
document.querySelectorAll('button.item').forEach((b) => b.addEventListener('click', () => {
    document.getElementById('out').textContent = [
        b.dataset.i,
        getComputedStyle(document.getElementById('probe')).width,
        sessionStorage.getItem('token'),
        String(navigator.webdriver),
        ${JSON.stringify(String(acceptLanguage || ''))},
        new Image().src = '/missing-' + b.dataset.i + '.png'
    ].join('|');
}));
</script>
</main></body></html>`;

// A small site: its home links to two pages, each showing the session's token.
const sitePage = (url) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Site</title></head>
<body><main><h1>Site</h1><button id="login" onclick="sessionStorage.setItem('token', 'abc')">Log in</button>
${url === '/site' ? '<a href="/site/a">A</a> <a href="/site/b">B</a>' : '<p id="token"></p><script>document.getElementById(\'token\').textContent = sessionStorage.getItem(\'token\') || \'none\';</script>'}
</main></body></html>`;

let server;
let base;

before(async () => {
    server = http.createServer((req, res) => {
        if (req.url.startsWith('/site')) {
            res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
            return res.end(sitePage(req.url));
        }
        if (req.url.startsWith('/list')) {
            res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
            return res.end(listPage(req.headers['accept-language']));
        }
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    await closeBrowser();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
});

function runList(concurrency, before = []) {
    return executeWorkflowRun({
        url: `${base}/list`,
        actions: [
            { type: 'injectCss', css: '#probe { width: 123px; }' },
            { type: 'click', selector: '#login' },
            ...before,
            {
                type: 'forEachElement', targetSelector: 'button.item', concurrency,
                actions: [
                    { type: 'click', selector: ':ctx' },
                    { type: 'getText', selector: '#out', var: 'seen' },
                    { type: 'collectOutput', key: 'seen', value: '{var:seen}' },
                ],
            },
        ],
    });
}

function rows(payload) {
    return payload.collectedOutputs
        .map((o) => String(o.value).split('|'))
        .sort((a, b) => Number(a[0]) - Number(b[0]));
}

describe('forEachElement worker pages', () => {
    test('at concurrency 2 each worker has the injected CSS, the session and the run\'s page setup, as the sequential loop does', async () => {
        const sequential = await runList(1);
        const parallel = await runList(2);
        assert.equal(sequential.status, 'done');
        assert.equal(parallel.status, 'done');

        const expected = ITEMS.map((i) => [String(i), '123px', 'abc', 'undefined']);
        assert.deepEqual(rows(sequential.payload).map((r) => r.slice(0, 4)), expected);
        assert.deepEqual(rows(parallel.payload).map((r) => r.slice(0, 4)), expected);

        const languages = new Set(rows(parallel.payload).map((r) => r[4]));
        assert.deepEqual([...languages], [rows(sequential.payload)[0][4]]);
    });

    test('a worker page\'s failed requests are reported with the run\'s', async () => {
        const { status, payload } = await runList(2);
        assert.equal(status, 'done');
        const missing = new Set(payload.runDiagnostics.badResponses.map((r) => (String(r.url).match(/missing-(\d)/) || [])[1]).filter(Boolean));
        assert.deepEqual([...missing].sort(), ITEMS.map(String));
    });

    test('CSS injected after a full reload of the start page is not carried to the workers', async () => {
        const { status, payload } = await runList(2, [{ type: 'navigate', url: `${base}/list?again` }]);
        assert.equal(status, 'done');
        const widths = new Set(rows(payload).map((r) => r[1]));
        assert.equal(widths.size, 1);
        assert.notEqual([...widths][0], '123px');
    });
});

describe('crawl worker pages', () => {
    test('at concurrency 2 each worker starts with the start page\'s session', async () => {
        const { status, payload } = await executeWorkflowRun({
            url: `${base}/site`,
            actions: [
                { type: 'click', selector: '#login' },
                {
                    type: 'crawlQueue', concurrency: 2, maxDepth: 1, maxPages: 3, perPageDelayMs: 0,
                    actions: [
                        { type: 'getText', selector: '#token', var: 'token', optional: true },
                        { type: 'collectOutput', key: 'token', value: '{var:token}' },
                    ],
                },
            ],
        });
        assert.equal(status, 'done');
        const tokens = payload.collectedOutputs
            .filter((o) => /\/site\/[ab]$/.test(o.url))
            .map((o) => o.value);
        assert.deepEqual(tokens, ['abc', 'abc']);
    });
});
