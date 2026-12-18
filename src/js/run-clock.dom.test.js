'use strict';
const {test, before, beforeEach} = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');

let createRunClock;
let estimator;
before(async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.Node = dom.window.Node;
    globalThis.HTMLElement = dom.window.HTMLElement;
    estimator = require('../shared/scan-time-estimate.js');
    globalThis.A11Y_SCAN_TIME_ESTIMATE = estimator;
    ({createRunClock} = await import('./run-clock.js'));
});

let el;
let clock;
let at;
let totals;
let estimate;
let ticks;
beforeEach(() => {
    document.body.innerHTML = '<p id="run-clock" hidden></p>';
    el = document.getElementById('run-clock');
    at = 0;
    totals = null;
    estimate = null;
    ticks = [];
    clock = createRunClock(el, {
        now: () => at,
        getTotals: () => totals,
        getEstimate: () => estimate,
        setInterval: (fn) => { ticks.push(fn); return ticks.length; },
        clearInterval: (id) => { ticks[id - 1] = null; },
    });
});
const tick = () => ticks.forEach((fn) => fn && fn());

test('a run shows its time from the start, counting each second', () => {
    clock.start();
    assert.equal(el.hidden, false);
    assert.equal(clock.text, '0s');
    at = 252000;
    tick();
    assert.equal(clock.text, '4m 12s');
});

test('its scans are counted as the queue counts them, with those before merging', () => {
    clock.start();
    totals = {scans: 1, scansRun: 1};
    tick();
    assert.equal(clock.text, '0s · 1 scan');
    totals = {scans: 7, scansRun: 9};
    tick();
    assert.equal(clock.text, '0s · 7 scans (9 before merging)');
});

test('its time left is the queue\'s, with where it comes from in its tooltip', () => {
    clock.start();
    estimate = {state: estimator.STATE.ESTIMATING, remainingMs: 6 * 60000, rangeMs: {low: 5 * 60000, high: 8 * 60000}, expectedScans: 20, scansDone: 7, count: 7, basis: 'own'};
    at = 60000;
    tick();
    const left = el.querySelector('.run-clock__left');
    assert.match(left.textContent, /^~6 min left$/);
    assert.match(left.title, /^Estimate: about 6 min left/);
    assert.equal(clock.text, `1m 00s · ${left.textContent}`);
});

test('once the run ends it says what it took, and stops counting', () => {
    clock.start();
    totals = {scans: 20, scansRun: 24};
    estimate = {state: estimator.STATE.ESTIMATING, remainingMs: 60000, rangeMs: null, expectedScans: 20, scansDone: 19, count: 19};
    at = 725000;
    clock.stop();
    assert.equal(clock.text, 'Took 12m 05s · 20 scans (24 before merging)');
    assert.ok(ticks.every((fn) => fn === null), 'no tick is left');
    at = 999000;
    clock.stop();
    assert.equal(clock.text, 'Took 12m 05s · 20 scans (24 before merging)');
});

test('a new run clears and hides it', () => {
    clock.start();
    clock.stop();
    clock.reset();
    assert.equal(el.hidden, true);
    assert.equal(clock.text, '');
    clock.stop();
    assert.equal(clock.text, '');
});
