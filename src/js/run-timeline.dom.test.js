'use strict';

// The run as a timeline (run-timeline.js), fed progress entries.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

let mod;
async function load() {
    if (!mod) mod = await import('./run-timeline.js');
    return mod;
}

const ev = (stepEvent, actionPath, extra = {}) => ({ extra: { stepEvent, actionPath, ...extra } });

function setup() {
    const doc = new JSDOM('<section class="run-timeline" hidden><ol></ol></section>').window.document;
    let t = 0;
    return { doc, list: doc.querySelector('ol'), tick: (ms) => { t += ms; }, now: () => t };
}

describe('run timeline', () => {
    test('a top-level step starts, runs and ends, with its time', async () => {
        const { createRunTimeline } = await load();
        const { doc, list, tick, now } = setup();
        const tl = createRunTimeline(list, { now, doc });
        tl.accept(ev('action-start', '1', { actionType: 'click', label: 'Accept cookies' }));
        assert.equal(doc.querySelector('.run-timeline').hasAttribute('hidden'), false, 'shown once a step starts');
        const li = list.querySelector('li');
        assert.equal(li.dataset.state, 'running');
        assert.equal(li.querySelector('.run-timeline__name').textContent, '1. Accept cookies');
        tick(1600);
        tl.accept(ev('action-end', '1'));
        assert.equal(li.dataset.state, 'done');
        assert.equal(li.querySelector('.run-timeline__state').textContent, 'Done');
        assert.equal(li.querySelector('.run-timeline__meta').textContent, 'click · 1.6s');
    });

    test('inner steps count toward their top-level step, and a failure inside is marked', async () => {
        const { createRunTimeline } = await load();
        const { doc, list, now } = setup();
        const tl = createRunTimeline(list, { now, doc });
        tl.accept(ev('action-start', '2', { actionType: 'group', label: 'Checkout' }));
        tl.accept(ev('action-start', '2.1', { actionType: 'click' }));
        tl.accept(ev('action-failed', '2.1'));
        tl.accept(ev('action-start', '2.2', { actionType: 'click' }));
        tl.accept(ev('action-end', '2'));
        assert.equal(list.children.length, 1, 'one row for the top-level step');
        const li = list.querySelector('li');
        assert.equal(li.dataset.innerFailed, 'true');
        assert.match(li.querySelector('.run-timeline__meta').textContent, /2 inner steps/);
        assert.equal(li.dataset.state, 'done');
    });

    test('failed and skipped steps say so in words', async () => {
        const { createRunTimeline } = await load();
        const { doc, list, now } = setup();
        const tl = createRunTimeline(list, { now, doc });
        tl.accept(ev('action-start', '1', { actionType: 'navigate' }));
        tl.accept(ev('action-failed', '1'));
        tl.accept(ev('action-skipped', '2', { actionType: 'a11yScan', label: 'Cart' }));
        const [a, b] = list.children;
        assert.equal(a.querySelector('.run-timeline__state').textContent, 'Failed');
        assert.equal(b.querySelector('.run-timeline__state').textContent, 'Skipped');
    });

    test('ignores what is not a step event, and resets for a new run', async () => {
        const { createRunTimeline } = await load();
        const { doc, list, now } = setup();
        const tl = createRunTimeline(list, { now, doc });
        tl.accept({ message: 'browsing to x' });
        tl.accept({ extra: { stepEvent: 'action-start' } });
        assert.equal(list.children.length, 0);
        tl.accept(ev('action-start', '1', { actionType: 'wait' }));
        tl.reset();
        assert.equal(list.children.length, 0);
        assert.equal(doc.querySelector('.run-timeline').hasAttribute('hidden'), true);
    });

    test('formats durations', async () => {
        const { formatDuration } = await load();
        assert.equal(formatDuration(850), '850ms');
        assert.equal(formatDuration(1600), '1.6s');
        assert.equal(formatDuration(125000), '2m 05s');
        assert.equal(formatDuration(NaN), '');
    });
});
