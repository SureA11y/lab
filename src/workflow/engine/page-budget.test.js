'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { createPageBudget, budgetSettingFrom, takePlace, takePlaceAlways, budgetOver, wantPlaces, workersAskedBy, loopAsksForItself } = require('./page-budget');

describe('page budget', () => {
    test('gives places until it is full, and takes each back once', () => {
        const budget = createPageBudget({ size: 2 });
        const a = budget.take();
        const b = budget.take();
        assert.equal(budget.take(), null);
        a();
        a();
        assert.deepEqual(budget.view(), { size: 2, used: 1, wanted: 0, waiting: 0 });
        assert.equal(typeof budget.take(), 'function');
        b();
    });

    test('takeAlways goes over the size, and over() says so', () => {
        const budget = createPageBudget({ size: 1 });
        budget.take();
        const extra = budget.takeAlways();
        assert.equal(budget.over(), true);
        extra();
        assert.equal(budget.over(), false);
    });

    test('a new run gets only a place no loop has asked for', () => {
        const budget = createPageBudget({ size: 3 });
        budget.take();
        const loop = {};
        budget.want(loop, 2);
        assert.equal(budget.takeForNew(), null);
        assert.equal(typeof budget.take(), 'function');
        budget.want(loop, 1);
        assert.equal(budget.takeForNew(), null);
        budget.want(loop, 0);
        assert.equal(typeof budget.takeForNew(), 'function');
        assert.equal(budget.view().wanted, 0);
    });

    test('a new run starts only with room for its page and the workers it will open', () => {
        const budget = createPageBudget({ size: 10 });
        budget.take();
        budget.want('run', 8);
        assert.equal(budget.takeForNew(8), null);
        const noLoop = budget.takeForNew(0);
        assert.equal(typeof noLoop, 'function');
        assert.equal(budget.takeForNew(0), null);
        noLoop();
        budget.setSize(17);
        assert.equal(budget.takeForNew(8), null);
        budget.setSize(18);
        assert.equal(typeof budget.takeForNew(8), 'function');
    });

    test('a free place goes to a run that started earlier before one that started later', () => {
        const budget = createPageBudget({ size: 4 });
        budget.take(0);
        budget.take(1);
        budget.want('older loop', 2, 0);
        assert.equal(budget.take(1), null);
        assert.equal(budget.over(1), false);
        budget.want('older loop', 3, 0);
        assert.equal(budget.over(1), true);
        assert.equal(budget.over(0), false);
        budget.want('older loop', 2, 0);
        assert.equal(typeof budget.take(0), 'function');
        budget.want('older loop', 1, 0);
        assert.equal(budget.take(1), null);
        budget.want('older loop', 0, 0);
        assert.equal(typeof budget.take(1), 'function');
    });

    test('a run that started earlier does not wait for what later runs ask for', () => {
        const budget = createPageBudget({ size: 2 });
        budget.want('later loop', 5, 3);
        assert.equal(typeof budget.take(0), 'function');
        assert.equal(typeof budget.take(0), 'function');
        assert.equal(budget.take(0), null);
    });

    test('says what the next waiting run needs', () => {
        const budget = createPageBudget({ size: 4 });
        budget.setWaiting(9);
        assert.equal(budget.view().waiting, 9);
        budget.setWaiting(0);
        assert.equal(budget.view().waiting, 0);
    });

    test('tells its listeners when a place is given back, the size grows or a loop wants fewer, until they stop listening', () => {
        const budget = createPageBudget({ size: 1 });
        let freed = 0;
        const stop = budget.onFree(() => { freed += 1; });
        const place = budget.take();
        place();
        place();
        budget.setSize(3);
        budget.setSize(2);
        budget.want('loop', 2);
        budget.want('loop', 1);
        stop();
        budget.take()();
        assert.equal(freed, 3);
    });

    test('a smaller size takes no place back, and is over it until places are given back', () => {
        const budget = createPageBudget({ size: 3 });
        const places = [budget.take(), budget.take(), budget.take()];
        budget.setSize(2);
        assert.equal(budget.over(), true);
        assert.equal(budget.take(), null);
        places[0]();
        assert.equal(budget.over(), false);
    });

    test('is unlimited without a size', () => {
        const budget = createPageBudget();
        for (let i = 0; i < 100; i += 1) assert.ok(budget.take());
        assert.deepEqual(budget.view(), { size: null, used: 100, wanted: 0, waiting: 0 });
    });

    test('reads A11Y_PAGE_BUDGET: auto unless a whole number above zero or off', () => {
        assert.deepEqual(budgetSettingFrom('24'), { mode: 'fixed', size: 24 });
        assert.deepEqual(budgetSettingFrom('off'), { mode: 'off', size: Infinity });
        assert.deepEqual(budgetSettingFrom(' OFF '), { mode: 'off', size: Infinity });
        for (const value of [undefined, '', 'auto', '0', '2.5', 'many']) {
            assert.deepEqual(budgetSettingFrom(value), { mode: 'auto', size: Infinity });
        }
    });

    test('a context finds the budget of its run, and one without a budget is unlimited', () => {
        const budget = createPageBudget({ size: 1 });
        const child = { _rootCtx: { pageBudget: budget } };
        takePlace(child);
        assert.equal(takePlace(child), null);
        takePlaceAlways(child);
        assert.equal(budgetOver(child), true);
        wantPlaces(child, 'loop', 2);
        assert.equal(budget.view().wanted, 2);

        assert.equal(typeof takePlace({}), 'function');
        assert.equal(budgetOver({}), false);
        wantPlaces({}, 'loop', 2);
    });

    test('reads the most workers a workflow opens at once from its parallel loops and crawls', () => {
        assert.equal(workersAskedBy({ actions: [{ type: 'a11yScan' }] }), 0);
        assert.equal(workersAskedBy({ actions: [{ type: 'forEachElement', concurrency: 1 }] }), 0);
        assert.equal(workersAskedBy({
            actions: [{ type: 'group', actions: [{ type: 'forEachElement', concurrency: 3 }] }],
            customSteps: [{ id: 'menu', actions: [{ type: 'crawlQueue', concurrency: 5 }] }],
        }), 5);
        assert.equal(workersAskedBy({ actions: [{ type: 'crawlQueue', concurrency: '{var:workers}' }] }), 8);
        assert.equal(workersAskedBy({ actions: [{ type: 'forEachElement', concurrency: 500 }] }), 8);
        assert.equal(workersAskedBy({ actions: [{ type: 'forEachElement', concurrency: 4, disabled: true }] }), 0);
        assert.equal(workersAskedBy(null), 0);
    });

    test('a loop lets go of what its run asked for, through the run\'s context', () => {
        let released = 0;
        const root = { releaseAskedPages: () => { released += 1; } };
        loopAsksForItself({ _rootCtx: root });
        loopAsksForItself(root);
        loopAsksForItself({});
        assert.equal(released, 2);
    });
});
