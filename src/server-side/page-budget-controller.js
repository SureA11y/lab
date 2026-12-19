'use strict';

/**
 * Sizes the page budget while a batch runs (docs/design/adaptive-load-design.md
 * §5), from the queue's samples. While what runs use and ask for, with what
 * the next waiting run needs, fills it and the machine has room, it grows: to
 * what a waiting run needs at once, else by a tenth. It shrinks by a quarter
 * when the processor is saturated or memory is short. A high heap or a slow
 * event loop only stop it growing: fewer pages would not give back what the
 * runs going hold. A smaller budget never stops a run: loops take fewer
 * workers between items, and new runs wait.
 */

const DEFAULTS = {
    // Shares of the machine.
    minAvailableMemPct: 15,
    shrinkAtCpuPct: 95,
    growBelowCpuPct: 85,
    // The governor's hold (queue-governor.js).
    holdAtHeapPct: 60,
    holdAtLoopDelayMs: 500,
    growPct: 10,
    shrinkTo: 0.75,
    // Samples to wait after a change before growing or shrinking again.
    settleSamples: 3,
};

function createBudgetController({ budget, totalMemMb = null, cpus = 1, ...options } = {}) {
    const o = { ...DEFAULTS, ...options };
    let settle = 0;
    let last = null;

    function shrinkReason(s) {
        if (Number.isFinite(s.availableMemMb) && totalMemMb > 0
            && s.availableMemMb < totalMemMb * o.minAvailableMemPct / 100) return 'memory is short';
        if (Number.isFinite(s.systemCpuPct) && s.systemCpuPct >= o.shrinkAtCpuPct) return 'the processor is saturated';
        return null;
    }

    function holdReason(s) {
        if (Number.isFinite(s.heapPct) && s.heapPct >= o.holdAtHeapPct) return "the server's memory is high";
        const delay = s.loopDelayMs && s.loopDelayMs.p99;
        if (Number.isFinite(delay) && delay > o.holdAtLoopDelayMs) return 'the server is slow to respond';
        if (Number.isFinite(s.systemCpuPct) && s.systemCpuPct >= o.growBelowCpuPct) return 'the processor is busy';
        return null;
    }

    function change(size, reason) {
        budget.setSize(size);
        settle = o.settleSamples;
        last = { size, reason };
        return last;
    }

    return {
        /** Starts a batch at one page a processor core. */
        start() {
            settle = 0;
            return change(Math.max(1, cpus), 'start');
        },

        /** Takes a sample; returns `{ size, reason }` when the size changed, else null. */
        observe(sample) {
            const s = sample || {};
            const { size, used, wanted = 0, waiting = 0 } = budget.view();
            if (size === null) return null;
            if (settle > 0) {
                settle -= 1;
                return null;
            }
            const shrink = shrinkReason(s);
            if (shrink) {
                const next = Math.max(1, Math.floor(size * o.shrinkTo));
                return next < size ? change(next, shrink) : null;
            }
            const needed = used + wanted + waiting;
            if (needed < size || holdReason(s)) return null;
            const step = size + Math.max(1, Math.ceil(size * o.growPct / 100));
            if (waiting > 0 && needed > step) return change(needed, 'a run is waiting');
            return change(step, 'there is room');
        },

        /** Unlimited again once the batch ends. */
        stop() {
            budget.setSize(Infinity);
            last = null;
        },

        view: () => last,
    };
}

module.exports = { createBudgetController, BUDGET_DEFAULTS: DEFAULTS };
