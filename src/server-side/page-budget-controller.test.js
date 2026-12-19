'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { createPageBudget } = require('../workflow/engine/page-budget');
const { createBudgetController } = require('./page-budget-controller');

const CALM = { systemCpuPct: 50, availableMemMb: 16000, heapPct: 10, loopDelayMs: { p99: 30 } };

function fill(budget) {
    const places = [];
    for (let p = budget.take(); p; p = budget.take()) places.push(p);
    return places;
}

function setup(options = {}) {
    const budget = createPageBudget();
    const controller = createBudgetController({ budget, totalMemMb: 32000, cpus: 10, settleSamples: 0, ...options });
    return { budget, controller };
}

describe('page budget controller', () => {
    test('starts a batch at one page a processor core, and is unlimited again at its end', () => {
        const { budget, controller } = setup();
        assert.deepEqual(controller.start(), { size: 10, reason: 'start' });
        assert.equal(budget.view().size, 10);
        controller.stop();
        assert.equal(budget.view().size, null);
        assert.equal(controller.view(), null);
    });

    test('grows by a tenth while the budget is full and the machine has room', () => {
        const { budget, controller } = setup();
        controller.start();
        fill(budget);
        assert.deepEqual(controller.observe(CALM), { size: 11, reason: 'there is room' });
        fill(budget);
        assert.deepEqual(controller.observe(CALM), { size: 13, reason: 'there is room' });
    });

    test('grows for what loops ask for and the next waiting run needs, before places are used', () => {
        const { budget, controller } = setup();
        controller.start();
        budget.take();
        budget.want('run', 8);
        assert.equal(controller.observe(CALM), null);
        budget.setWaiting(9);
        assert.deepEqual(controller.observe(CALM), { size: 18, reason: 'a run is waiting' });
    });

    test('grows by a tenth for a waiting run that needs less than that', () => {
        const { budget, controller } = setup();
        controller.start();
        fill(budget);
        budget.setWaiting(1);
        assert.deepEqual(controller.observe(CALM), { size: 11, reason: 'there is room' });
    });

    test('a busy processor keeps a waiting run waiting', () => {
        const { budget, controller } = setup();
        controller.start();
        budget.take();
        budget.want('run', 8);
        budget.setWaiting(9);
        assert.equal(controller.observe({ ...CALM, systemCpuPct: 88 }), null);
        assert.equal(budget.view().size, 10);
    });

    test('does not grow while places are free', () => {
        const { budget, controller } = setup();
        controller.start();
        budget.take();
        assert.equal(controller.observe(CALM), null);
        assert.equal(budget.view().size, 10);
    });

    test('shrinks by a quarter when the processor is saturated or memory is short', () => {
        const { budget, controller } = setup();
        controller.start();
        assert.deepEqual(controller.observe({ ...CALM, systemCpuPct: 97 }), { size: 7, reason: 'the processor is saturated' });
        assert.deepEqual(controller.observe({ ...CALM, availableMemMb: 4000 }), { size: 5, reason: 'memory is short' });
        assert.equal(budget.view().size, 5);
    });

    test('a high heap, a slow event loop or a busy processor only stop it growing', () => {
        const { budget, controller } = setup();
        controller.start();
        fill(budget);
        assert.equal(controller.observe({ ...CALM, heapPct: 62 }), null);
        assert.equal(controller.observe({ ...CALM, loopDelayMs: { p99: 900 } }), null);
        assert.equal(controller.observe({ ...CALM, systemCpuPct: 88 }), null);
        assert.equal(budget.view().size, 10);
    });

    test('never goes below one page', () => {
        const { budget, controller } = setup({ cpus: 1 });
        controller.start();
        assert.equal(controller.observe({ ...CALM, systemCpuPct: 99 }), null);
        assert.equal(budget.view().size, 1);
    });

    test('waits a few samples after each change before the next', () => {
        const { budget, controller } = setup({ settleSamples: 2 });
        controller.start();
        fill(budget);
        assert.equal(controller.observe(CALM), null);
        assert.equal(controller.observe({ ...CALM, systemCpuPct: 99 }), null);
        assert.deepEqual(controller.observe(CALM), { size: 11, reason: 'there is room' });
    });

    test('a missing reading counts as no pressure', () => {
        const { budget, controller } = setup();
        controller.start();
        fill(budget);
        assert.deepEqual(controller.observe({}), { size: 11, reason: 'there is room' });
    });
});
