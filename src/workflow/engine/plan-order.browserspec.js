'use strict';

// Real-Chrome test: a run's scans come in the report in the order its steps
// and loop items come, whichever parallel loop item finishes first.
//
// Not named *.test.js, so `npm test` does not need Chrome; run with
//   npm run test:dom

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { executeWorkflowRun } = require('../../server-side/workflow-run');
const { closeBrowser } = require('../../server-side/a11y-runner');

// The first section is the slowest, so in parallel it finishes last.
const DELAYS = [600, 300, 0];

const home = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Home</title></head>
<body><main><h1>Home</h1>
${DELAYS.map((ms, i) => `<section class="sec"><h2>S${i}</h2><span class="delay">${ms}</span>
<button class="pg">S${i} P0</button> <button class="pg">S${i} P1</button></section>`).join('\n')}
</main></body></html>`;

const site = (url) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Site</title></head>
<body><main><h1>${url}</h1>${url === '/site' ? '<a href="/site/a">A</a> <a href="/site/b">B</a> <a href="/site/c">C</a>' : ''}</main></body></html>`;

let server;
let base;

before(async () => {
    server = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
        res.end(req.url.startsWith('/site') ? site(req.url) : home);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    await closeBrowser();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
});

function run(concurrency, pageSteps, customSteps, { inner = {}, outer = {} } = {}) {
    return executeWorkflowRun({
        url: `${base}/home`,
        customSteps,
        actions: [
            { type: 'a11yScan', label: 'Home' },
            {
                type: 'forEachElement', targetSelector: 'section.sec', concurrency, ...outer,
                actions: [
                    { type: 'getText', selector: ':ctx .delay', var: 'delay' },
                    { type: 'wait', ms: '{var:delay}' },
                    {
                        type: 'forEachElement', targetSelector: ':ctx button.pg', ...inner,
                        actions: [
                            { type: 'getText', selector: ':ctx', var: 'page' },
                            { type: 'wait', ms: '{var:delay}' },
                            ...pageSteps,
                        ],
                    },
                ],
            },
            { type: 'a11yScan', label: 'End' },
        ],
    });
}

const PAGES = ['S0 P0', 'S0 P1', 'S1 P0', 'S1 P1', 'S2 P0', 'S2 P1'];
const labels = (payload) => payload.scans.map((s) => s.label);
const ids = (payload) => payload.scans.map((s) => s.id);
const numbered = (n) => Array.from({ length: n }, (_, i) => `scan-${i + 1}`);

describe('scan order', () => {
    test('a parallel loop\'s scans come in plan order, as the sequential run\'s do, and are numbered in it', async () => {
        const steps = [{ type: 'a11yScan', label: '{var:page}' }];
        const sequential = await run(1, steps);
        const parallel = await run(3, steps);
        const expected = ['Home', ...PAGES, 'End'];

        assert.equal(sequential.status, 'done');
        assert.equal(parallel.status, 'done');
        assert.deepEqual(labels(sequential.payload), expected);
        assert.deepEqual(labels(parallel.payload), expected);
        assert.deepEqual(ids(parallel.payload), numbered(expected.length));
        assert.ok(!JSON.stringify(parallel.payload.scans).includes('planOrder'), 'the report keeps its format');
    });

    test('merged scans keep plan order and their contexts', async () => {
        const { status, payload } = await run(3, [{
            type: 'mergedScan', label: '{var:page}',
            actions: [{ type: 'a11yScan', label: 'first' }, { type: 'a11yScan', label: 'second' }],
        }]);
        assert.equal(status, 'done');
        assert.deepEqual(labels(payload), ['Home', ...PAGES, 'End']);
        assert.deepEqual(ids(payload), numbered(PAGES.length + 2));
        for (const scan of payload.scans.filter((s) => s.mergedScan)) {
            assert.deepEqual(scan.contexts.map((c) => c.name), ['first', 'second']);
        }
    });

    test('scans repeated inside a custom step keep plan order', async () => {
        const customSteps = [{
            id: 'scan-twice', name: 'Scan twice',
            actions: [{ type: 'repeat', repetitions: 2, actions: [{ type: 'a11yScan', label: '{var:page} #{var:oneBased}' }] }],
        }];
        const { status, payload } = await run(3, [{ type: 'runCustomStep', customStepId: 'scan-twice' }], customSteps);
        assert.equal(status, 'done');
        assert.deepEqual(labels(payload), ['Home', ...PAGES.flatMap((p) => [`${p} #1`, `${p} #2`]), 'End']);
    });

    test('with both loops parallel, or reversed, scans come as a one-at-a-time run gives them', async () => {
        const steps = [{ type: 'a11yScan', label: '{var:page}' }];
        const both = await run(3, steps, undefined, { inner: { concurrency: 2 } });
        assert.equal(both.status, 'done');
        assert.deepEqual(labels(both.payload), ['Home', ...PAGES, 'End']);

        const reversed = await run(3, steps, undefined, { outer: { reverse: true } });
        const reversedOneAtATime = await run(1, steps, undefined, { outer: { reverse: true } });
        assert.equal(reversed.status, 'done');
        assert.deepEqual(labels(reversed.payload), labels(reversedOneAtATime.payload));
        assert.deepEqual(labels(reversed.payload), ['Home', 'S2 P0', 'S2 P1', 'S1 P0', 'S1 P1', 'S0 P0', 'S0 P1', 'End']);
    });

    test('skipped and failed items leave the other scans in plan order', async () => {
        const { status, payload } = await run(3, [
            { type: 'skipIteration', var: 'page', varEquals: 'S1 P0' },
            { type: 'if', var: 'page', equals: 'S0 P1', actions: [{ type: 'click', selector: '#missing', timeout: 300 }] },
            { type: 'a11yScan', label: '{var:page}' },
        ], undefined, { inner: { continueOnIterationError: true } });
        assert.equal(status, 'done');
        assert.deepEqual(labels(payload), ['Home', 'S0 P0', 'S1 P1', 'S2 P0', 'S2 P1', 'End']);
    });

    test('a merged scan made of a parallel loop\'s scans comes where it starts', async () => {
        const { status, payload } = await executeWorkflowRun({
            url: `${base}/home`,
            actions: [
                { type: 'a11yScan', label: 'Before' },
                {
                    type: 'mergedScan', label: 'Sections',
                    actions: [{
                        type: 'forEachElement', targetSelector: 'section.sec', concurrency: 3,
                        actions: [
                            { type: 'getText', selector: ':ctx .delay', var: 'delay' },
                            { type: 'wait', ms: '{var:delay}' },
                            { type: 'getText', selector: ':ctx h2', var: 'sec' },
                            { type: 'a11yScan', label: '{var:sec}' },
                        ],
                    }],
                },
                { type: 'a11yScan', label: 'After' },
            ],
        });
        assert.equal(status, 'done');
        assert.deepEqual(labels(payload), ['Before', 'Sections', 'After']);
        assert.deepEqual(payload.scans[1].contexts.map((c) => c.name).sort(), ['S0', 'S1', 'S2']);
    });

    test('a parallel crawl still scans every page once', async () => {
        const { status, payload } = await executeWorkflowRun({
            url: `${base}/site`,
            actions: [{
                type: 'crawlQueue', concurrency: 2, maxDepth: 1, maxPages: 4, perPageDelayMs: 0,
                actions: [{ type: 'a11yScan', label: 'Crawled' }],
            }],
        });
        assert.equal(status, 'done');
        assert.deepEqual(payload.scans.map((s) => new URL(s.url).pathname).sort(), ['/site', '/site/a', '/site/b', '/site/c']);
        assert.deepEqual(ids(payload), numbered(4));
    });
});
