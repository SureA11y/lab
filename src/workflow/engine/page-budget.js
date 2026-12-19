'use strict';

// How many pages the server's runs may have open at once, shared by the
// queue's runs and every parallel loop's and crawl's workers (one place a
// page). A11Y_PAGE_BUDGET: unset or `auto`, sized while a batch runs
// (page-budget-controller.js); a number, that size; `off`, unlimited.

const NO_PLACE = () => {};

function createPageBudget({size: initialSize = Infinity} = {}) {
    let size = initialSize;
    let used = 0;
    const listeners = new Set();
    // What each loop still asks for, so free places go to runs already going.
    const wants = new Map();

    function notify() {
        for (const fn of [...listeners]) {
            try {
                fn();
            } catch {
            }
        }
    }

    function place() {
        used += 1;
        let given = false;
        return () => {
            if (given) return;
            given = true;
            used -= 1;
            notify();
        };
    }

    const wanted = () => {
        let n = 0;
        for (const w of wants.values()) n += w;
        return n;
    };

    return {
        /** A free place, as the function that gives it back; null when none is free. */
        take: () => (used < size ? place() : null),
        /** A free place no loop of a run going has asked for: for a new run. */
        takeForNew: () => (used + wanted() < size ? place() : null),
        /** A place even when none is free, for a page that has to open. */
        takeAlways: place,
        over: () => used > size,
        /** How many more places `key` (a loop) could use now; 0 when it is done. */
        want(key, n) {
            const before = wants.get(key) || 0;
            if (n > 0) wants.set(key, n);
            else wants.delete(key);
            if (n < before) notify();
        },
        setSize(n) {
            const grew = n > size;
            size = n;
            if (grew) notify();
        },
        /** Calls `fn` each time a place is given back, the size grows or a loop wants fewer; returns what stops it. */
        onFree(fn) {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
        view: () => ({size: Number.isFinite(size) ? size : null, used, wanted: wanted()}),
    };
}

/** What A11Y_PAGE_BUDGET asks for: `{ mode: 'auto' | 'fixed' | 'off', size }`. */
function budgetSettingFrom(value) {
    const text = String(value ?? '').trim().toLowerCase();
    if (text === 'off') return {mode: 'off', size: Infinity};
    const n = Number(text);
    if (text && Number.isInteger(n) && n > 0) return {mode: 'fixed', size: n};
    return {mode: 'auto', size: Infinity};
}

let shared = null;

/** The server's one budget. */
function sharedPageBudget() {
    if (!shared) {
        const setting = budgetSettingFrom(process.env.A11Y_PAGE_BUDGET);
        shared = createPageBudget({size: setting.size});
        shared.setting = setting;
    }
    return shared;
}

function budgetOf(ctx) {
    return ctx?.pageBudget || ctx?._rootCtx?.pageBudget || null;
}

/** A free place in the run's budget, or null; a run without one is unlimited. */
function takePlace(ctx) {
    const budget = budgetOf(ctx);
    return budget ? budget.take() : NO_PLACE;
}

function takePlaceAlways(ctx) {
    const budget = budgetOf(ctx);
    return budget ? budget.takeAlways() : NO_PLACE;
}

function budgetOver(ctx) {
    const budget = budgetOf(ctx);
    return budget ? budget.over() : false;
}

function wantPlaces(ctx, key, n) {
    const budget = budgetOf(ctx);
    if (budget) budget.want(key, n);
}

module.exports = {
    createPageBudget,
    budgetSettingFrom,
    sharedPageBudget,
    takePlace,
    takePlaceAlways,
    budgetOver,
    wantPlaces,
};
