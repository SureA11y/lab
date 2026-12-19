'use strict';

// How many pages the server's runs may have open at once, shared by the
// queue's runs and every parallel loop's and crawl's workers (one place a
// page). A11Y_PAGE_BUDGET: unset or `auto`, sized while a batch runs
// (page-budget-controller.js); a number, that size; `off`, unlimited.

const {clampConcurrency} = require('./step-helpers');

const NO_PLACE = () => {};
const PARALLEL_STEPS = new Set(['forEachElement', 'crawlQueue']);

function createPageBudget({size: initialSize = Infinity} = {}) {
    let size = initialSize;
    let used = 0;
    const listeners = new Set();
    // What each loop, or run before its loop starts, still asks for, with its
    // run's rank (lower started first), so free places go to runs going and,
    // among them, to the one that started first.
    const wants = new Map();
    // What the next waiting run needs, for sizing: places no run holds yet.
    let waiting = 0;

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

    const wanted = (belowRank = Infinity) => {
        let n = 0;
        for (const w of wants.values()) if (w.rank < belowRank) n += w.n;
        return n;
    };

    return {
        /** A free place no run started earlier asks for, as the function that gives it back; null when none. */
        take: (rank = 0) => (used + wanted(rank) < size ? place() : null),
        /** A place for a new run, when there is room for it and the `asked` workers it will open beside what runs going ask for. */
        takeForNew: (asked = 0) => (used + wanted() + 1 + asked <= size ? place() : null),
        /** A place even when none is free, for a page that has to open. */
        takeAlways: place,
        /** Over the size, or holding places a run started earlier asks for. */
        over: (rank = 0) => used + wanted(rank) > size,
        /** How many more places `key` (a loop of the run ranked `rank`) could use now; 0 when it is done. */
        want(key, n, rank = 0) {
            const before = wants.get(key)?.n || 0;
            if (n > 0) wants.set(key, {n, rank});
            else wants.delete(key);
            if (n < before) notify();
        },
        setWaiting(n) {
            waiting = n > 0 ? n : 0;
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
        view: () => ({size: Number.isFinite(size) ? size : null, used, wanted: wanted(), waiting}),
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

/**
 * The most workers a run of `spec` opens at once: the highest concurrency of
 * its parallel loops and crawls, custom steps included, a concurrency known
 * only at run time counting as the most allowed; 0 without one.
 */
function workersAskedBy(spec) {
    let most = 0;
    const seen = new Set();
    const walk = (node) => {
        if (!node || typeof node !== 'object' || seen.has(node)) return;
        seen.add(node);
        if (Array.isArray(node)) {
            node.forEach(walk);
            return;
        }
        if (PARALLEL_STEPS.has(node.type) && node.disabled !== true && node.concurrency !== undefined) {
            const raw = node.concurrency;
            const n = (typeof raw === 'string' && raw.includes('{')) ? clampConcurrency(Number.MAX_SAFE_INTEGER) : clampConcurrency(raw);
            if (n > 1) most = Math.max(most, n);
        }
        for (const value of Object.values(node)) walk(value);
    };
    walk(spec && spec.actions);
    walk(spec && spec.customSteps);
    return most;
}

function budgetOf(ctx) {
    return ctx?.pageBudget || ctx?._rootCtx?.pageBudget || null;
}

function rankOf(ctx) {
    return ctx?.pageRank ?? ctx?._rootCtx?.pageRank ?? 0;
}

/** A free place in the run's budget, or null; a run without one is unlimited. */
function takePlace(ctx) {
    const budget = budgetOf(ctx);
    return budget ? budget.take(rankOf(ctx)) : NO_PLACE;
}

function takePlaceAlways(ctx) {
    const budget = budgetOf(ctx);
    return budget ? budget.takeAlways() : NO_PLACE;
}

function budgetOver(ctx) {
    const budget = budgetOf(ctx);
    return budget ? budget.over(rankOf(ctx)) : false;
}

function wantPlaces(ctx, key, n) {
    const budget = budgetOf(ctx);
    if (budget) budget.want(key, n, rankOf(ctx));
}

/** A run's first parallel loop now asks for its own workers: what the run asked for as it started is let go. */
function loopAsksForItself(ctx) {
    const root = ctx?._rootCtx || ctx;
    if (typeof root?.releaseAskedPages === 'function') root.releaseAskedPages();
}

module.exports = {
    createPageBudget,
    budgetSettingFrom,
    sharedPageBudget,
    takePlace,
    takePlaceAlways,
    budgetOver,
    wantPlaces,
    workersAskedBy,
    loopAsksForItself,
};
