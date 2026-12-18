'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { takeOrderKey, loopOrder, compareOrderKeys, inPlanOrder } = require('./plan-order');

describe('plan order', () => {
    test('scans and loop items take places as a one-at-a-time run would', () => {
        const ctx = {};
        const first = takeOrderKey(ctx);
        const item = loopOrder(ctx);
        const after = takeOrderKey(ctx);

        const itemCtx = { _orderFrame: item(1) };
        const inSecondItem = takeOrderKey(itemCtx);
        const inner = loopOrder(itemCtx);
        const innerScan = takeOrderKey({ _orderFrame: inner(0) });
        const inFirstItem = takeOrderKey({ _orderFrame: item(0) });

        const keys = [after, innerScan, first, inFirstItem, inSecondItem];
        assert.deepEqual(keys.sort(compareOrderKeys), [first, inFirstItem, inSecondItem, innerScan, after]);
    });

    test('entries are sorted only when every one has a key, and ties keep their order', () => {
        const a = { id: 'a', planOrder: [2] };
        const b = { id: 'b', planOrder: [1, 0, 0] };
        const c = { id: 'c', planOrder: [1, 0, 0] };
        assert.deepEqual(inPlanOrder([a, b, c]).map((e) => e.id), ['b', 'c', 'a']);
        assert.deepEqual(inPlanOrder([a, b, { id: 'x' }]).map((e) => e.id), ['a', 'b', 'x']);
        assert.deepEqual(inPlanOrder([]), []);
    });

    test('a context without its own frame starts one', () => {
        assert.deepEqual(takeOrderKey({}), [0]);
        assert.equal(takeOrderKey(null), null);
    });
});
