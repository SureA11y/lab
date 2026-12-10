'use strict';

// Runs that start together, before the shared browser is up, share the one
// launch: each launched its own, and only the last was kept.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');

test('runs that start together share one browser launch', async () => {
    let launches = 0;
    const fakeBrowser = () => ({ connected: true, on() {}, targets: () => [], close: async () => {} });
    const fakePuppeteer = { launch: async () => { launches += 1; await new Promise((r) => setTimeout(r, 20)); return fakeBrowser(); } };
    const load = Module._load;
    Module._load = function (request, ...rest) {
        if (request === 'puppeteer') return fakePuppeteer;
        return load.call(this, request, ...rest);
    };
    try {
        delete require.cache[require.resolve('./a11y-runner')];
        const { getBrowser } = require('./a11y-runner');
        const browsers = await Promise.all([getBrowser(), getBrowser(), getBrowser(), getBrowser()]);
        assert.equal(launches, 1);
        assert.ok(browsers.every((b) => b === browsers[0]));
        await getBrowser();
        assert.equal(launches, 1, 'the one up is reused');
    } finally {
        Module._load = load;
        delete require.cache[require.resolve('./a11y-runner')];
    }
});

// Chrome's HTTPS-First tried https://wdyc.ch/ for http://wdyc.ch/ and, when
// that was slow, showed its warning page: the run failed with
// net::ERR_BLOCKED_BY_CLIENT. Both shared browsers launch without it.
test('both shared browsers launch without HTTPS-First or the move of http addresses to https', async () => {
    const launched = [];
    const fakeBrowser = () => ({ connected: true, on() {}, targets: () => [], close: async () => {} });
    const fakePuppeteer = { launch: async (opts) => { launched.push(opts); return fakeBrowser(); } };
    const load = Module._load;
    Module._load = function (request, ...rest) {
        if (request === 'puppeteer') return fakePuppeteer;
        return load.call(this, request, ...rest);
    };
    try {
        delete require.cache[require.resolve('./a11y-runner')];
        const { getBrowser } = require('./a11y-runner');
        await getBrowser();
        await getBrowser({ acceptUntrustedCerts: true });
        assert.equal(launched.length, 2);
        for (const opts of launched) {
            const disabled = opts.args
                .filter((a) => a.startsWith('--disable-features='))
                .flatMap((a) => a.slice('--disable-features='.length).split(','));
            assert.ok(disabled.includes('HttpsFirstBalancedMode'), 'HTTPS-First is off');
            assert.ok(disabled.includes('HttpsUpgrades'), 'http addresses are not moved to https');
            assert.ok(opts.args.includes('--disable-blink-features=AutomationControlled'));
        }
    } finally {
        Module._load = load;
        delete require.cache[require.resolve('./a11y-runner')];
    }
});

// The setting that leaves HTTPS-First on is set when a browser launches, so a
// run that asks for it gets a browser of its own, never one launched without
// it, and the other way round.
test('a run that leaves HTTPS-First on gets its own browser, launched without the flags that turn it off', async () => {
    const launched = [];
    const fakeBrowser = () => ({ connected: true, on() {}, targets: () => [], close: async () => {} });
    const fakePuppeteer = { launch: async (opts) => { launched.push(opts); return fakeBrowser(); } };
    const load = Module._load;
    Module._load = function (request, ...rest) {
        if (request === 'puppeteer') return fakePuppeteer;
        return load.call(this, request, ...rest);
    };
    try {
        delete require.cache[require.resolve('./a11y-runner')];
        const { getBrowser, browserKey, launchArgs, BROWSER_ARGS } = require('./a11y-runner');
        assert.deepEqual(
            [browserKey(), browserKey({ acceptUntrustedCerts: true }), browserKey({ httpsFirst: true }), browserKey({ acceptUntrustedCerts: true, httpsFirst: true })],
            ['strict', 'untrusted', 'strict+https-first', 'untrusted+https-first']);
        assert.deepEqual(launchArgs(), [...BROWSER_ARGS]);
        assert.ok(!launchArgs({ httpsFirst: true }).some((a) => /HttpsUpgrades|HttpsFirstBalancedMode/.test(a)));

        const strict = await getBrowser();
        const first = await getBrowser({ httpsFirst: true });
        assert.notEqual(first, strict, 'not the browser launched with HTTPS-First off');
        assert.equal(await getBrowser({ httpsFirst: true }), first, 'reused by the next run that asks for it');
        assert.equal(await getBrowser(), strict, 'and the default one is still the default');
        const both = await getBrowser({ acceptUntrustedCerts: true, httpsFirst: true });
        assert.notEqual(both, first);
        assert.equal(launched.length, 3);
        assert.ok(launched[0].args.some((a) => /HttpsFirstBalancedMode/.test(a)));
        assert.ok(!launched[1].args.some((a) => /HttpsFirstBalancedMode/.test(a)));
        assert.equal(launched[2].acceptInsecureCerts, true);
        assert.ok(!launched[2].args.some((a) => /HttpsFirstBalancedMode/.test(a)));
    } finally {
        Module._load = load;
        delete require.cache[require.resolve('./a11y-runner')];
    }
});

test('a public page opened over http gets its note on the scan and in the log, once per origin', () => {
    const { notePlainHttp } = require('./a11y-runner');
    const ctx = {};
    const log = [];
    const progress = (e) => log.push(e);
    const first = { notices: [{ code: 'page-not-ready', message: 'x' }] };
    notePlainHttp(first, 'http://wdyc.ch/', ctx, progress);
    assert.deepEqual(first.notices.map((n) => n.code), ['opened-over-http', 'page-not-ready']);
    assert.equal(log.length, 1);
    assert.equal(log[0].type, 'warn');
    assert.match(log[0].message, /^Opened over http: http:\/\/wdyc\.ch did not redirect to https/);

    const second = {};
    assert.equal(notePlainHttp(second, 'http://wdyc.ch/contact', ctx, progress), null);
    assert.equal(second.notices, undefined);
    const secure = {};
    assert.equal(notePlainHttp(secure, 'https://www.wdyc.ch/', ctx, progress), null);
    assert.equal(log.length, 1, 'logged once for the origin');
});
