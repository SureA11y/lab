'use strict';

// Where a scan comes in the run as if every loop ran one item at a time: a
// list of numbers, a loop's place and item index for each loop it runs in,
// then its own place among what that item did. Parallel loop items finish in
// any order; sorting by this puts their scans back in the plan's order.

function frameOf(ctx) {
    if (!ctx._orderFrame) ctx._orderFrame = {prefix: [], next: 0};
    return ctx._orderFrame;
}

/** The next place in the current frame, for a scan. */
function takeOrderKey(ctx) {
    if (!ctx) return null;
    const frame = frameOf(ctx);
    return frame.prefix.concat([frame.next++]);
}

/** Takes a loop's place, and returns the frame for each of its items. */
function loopOrder(ctx) {
    if (!ctx) return () => undefined;
    const frame = frameOf(ctx);
    const at = frame.next++;
    return (itemIndex) => ({prefix: frame.prefix.concat([at, itemIndex]), next: 0});
}

function compareOrderKeys(a, b) {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i += 1) {
        if (a[i] !== b[i]) return a[i] - b[i];
    }
    return a.length - b.length;
}

/** The entries in plan order when every one has its key, else as they are. */
function inPlanOrder(entries) {
    const list = Array.isArray(entries) ? entries : [];
    if (!list.length || !list.every((e) => e && Array.isArray(e.planOrder))) return list;
    return list
        .map((e, i) => ({e, i}))
        .sort((x, y) => compareOrderKeys(x.e.planOrder, y.e.planOrder) || (x.i - y.i))
        .map((x) => x.e);
}

module.exports = {frameOf, takeOrderKey, loopOrder, compareOrderKeys, inPlanOrder};
