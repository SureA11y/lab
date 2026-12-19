'use strict';

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { createRunPacer } = require('./run-pacer');

function setup() {
    let t = 0;
    const pacer = createRunPacer({ now: () => t, settleMs: 10, windowMs: 60000 });
    return {
        pacer,
        at: (ms) => { t = ms; },
        // `perMinute` scans spread over the next minute, from `from`.
        scans(from, perMinute) {
            for (let i = 0; i < perMinute; i += 1) {
                t = from + Math.floor(i * 60000 / perMinute);
                pacer.scan();
            }
        },
    };
}

describe('run pacer', () => {
    test('holds the next run while it measures what the last one added', () => {
        const { pacer } = setup();
        assert.equal(pacer.allowsStart(0), true);
        assert.equal(pacer.underway(1), 60010);
        assert.equal(pacer.allowsStart(1), false);
        assert.equal(pacer.settle(), null);
    });

    test('keeps adding runs while each one adds at least a quarter of an average run', () => {
        const { pacer, at, scans } = setup();
        pacer.underway(1);
        scans(10, 100);
        at(60010);
        assert.deepEqual(pacer.settle(), { runs: 1, rate: 100, before: null, limit: null, decision: 'more' });
        assert.equal(pacer.allowsStart(1), true);

        pacer.underway(2);
        scans(60020, 160);
        at(120020);
        assert.deepEqual(pacer.settle(), { runs: 2, rate: 160, before: 100, limit: null, decision: 'more' });
        assert.equal(pacer.allowsStart(2), true);
    });

    test('stops adding runs when one adds less than a quarter of an average run, and does not replace it', () => {
        const { pacer, at, scans } = setup();
        pacer.underway(2);
        scans(10, 200);
        at(60010);
        pacer.settle();

        pacer.underway(3);
        scans(60020, 220);
        at(120020);
        assert.deepEqual(pacer.settle(), { runs: 3, rate: 220, before: 200, limit: 2, decision: 'enough' });
        assert.equal(pacer.allowsStart(1), true);
        assert.equal(pacer.allowsStart(2), false);
    });

    test('after a run ends at the limit, it measures the batch and tries one more', () => {
        const { pacer, at, scans } = setup();
        pacer.underway(2);
        scans(10, 200);
        at(60010);
        pacer.settle();
        pacer.underway(3);
        scans(60020, 210);
        at(120020);
        assert.equal(pacer.settle().limit, 2);

        assert.equal(pacer.ended(2), 60010);
        assert.equal(pacer.allowsStart(2), false);
        scans(120030, 150);
        at(180030);
        assert.deepEqual(pacer.settle(), { runs: 2, rate: 150, before: 210, limit: null, decision: 'try one more' });
        assert.equal(pacer.allowsStart(2), true);
    });

    test('below the limit, a run ending leaves the next start to the run that takes its place', () => {
        const { pacer, at, scans } = setup();
        pacer.underway(3);
        scans(10, 200);
        at(60010);
        pacer.settle();
        pacer.underway(4);
        scans(60020, 205);
        at(120020);
        pacer.settle();
        assert.equal(pacer.ended(2), null);
        assert.equal(pacer.allowsStart(2), true);
    });

    test('a run that slowed the batch down is one too many', () => {
        const { pacer, at, scans } = setup();
        pacer.underway(4);
        scans(10, 280);
        at(60010);
        pacer.settle();

        pacer.underway(5);
        scans(60020, 250);
        at(120020);
        assert.equal(pacer.settle().limit, 4);
        assert.equal(pacer.allowsStart(4), false);
        assert.equal(pacer.allowsStart(3), true);
    });

    test('a run started in place of one that ended is not judged as one more', () => {
        const { pacer, at, scans } = setup();
        pacer.underway(3);
        scans(10, 270);
        at(60010);
        pacer.settle();

        pacer.underway(3);
        scans(60020, 200);
        at(120020);
        assert.equal(pacer.settle().decision, 'more');
        assert.equal(pacer.allowsStart(3), true);
    });

    test('a run ending while it measures drops the measurement', () => {
        const { pacer } = setup();
        pacer.underway(2);
        assert.equal(pacer.ended(1), null);
        assert.equal(pacer.allowsStart(1), true);
        assert.equal(pacer.settle(), null);
    });

    test('with nothing running a run always starts', () => {
        const { pacer } = setup();
        pacer.underway(1);
        assert.equal(pacer.allowsStart(0), true);
    });
});
