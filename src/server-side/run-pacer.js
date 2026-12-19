'use strict';

/**
 * How many runs a batch keeps going (docs/design/adaptive-load-design.md §6):
 * the next run starts only while the last one added at least a quarter of an
 * average run's scans a minute, measured again after each run ends.
 */

const DEFAULTS = {
    // A new run's workers open over a few seconds: it is measured after that.
    settleMs: 15 * 1000,
    windowMs: 45 * 1000,
    minGainShare: 0.25,
};

function createRunPacer({ now = Date.now, ...options } = {}) {
    const o = { ...DEFAULTS, ...options };
    const scanTimes = [];
    let limit = Infinity;
    let probe = null;
    let last = null;

    function rateIn(from, to) {
        let n = 0;
        for (const t of scanTimes) if (t >= from && t < to) n += 1;
        return n * 60000 / (to - from);
    }

    function measure(runs) {
        const from = now() + o.settleMs;
        probe = { runs, from, due: from + o.windowMs };
        return o.settleMs + o.windowMs;
    }

    function settle() {
        if (!probe || now() < probe.due) return null;
        const p = probe;
        probe = null;
        const rate = rateIn(p.from, p.due);
        let decision = 'more';
        // Only a run added beside the ones measured last says what one more run gives.
        if (last && p.runs === last.runs + 1) {
            const share = last.rate / last.runs;
            const gain = rate - last.rate;
            if (gain < o.minGainShare * share) {
                // The run added goes on, but is not replaced when it ends.
                limit = Math.max(1, p.runs - 1);
                decision = 'enough';
            }
        } else if (Number.isFinite(limit)) {
            limit = Infinity;
            decision = 'try one more';
        }
        const result = { runs: p.runs, rate: Math.round(rate), before: last ? Math.round(last.rate) : null, limit: Number.isFinite(limit) ? limit : null, decision };
        last = { rate, runs: p.runs };
        return result;
    }

    return {
        scan() {
            const t = now();
            scanTimes.push(t);
            const keepFrom = t - 2 * (o.settleMs + o.windowMs);
            while (scanTimes.length && scanTimes[0] < keepFrom) scanTimes.shift();
        },
        /** A run is underway with `runs` going: measure the batch once it settles; returns when that is due, in ms. */
        underway: measure,
        /**
         * A run ended, with `runs` still going: a measurement that had it going
         * no longer holds. With no run to start in its place, the batch is
         * measured as it is; returns when that is due, in ms, or null.
         */
        ended(runs) {
            probe = null;
            return runs > 0 && runs >= limit ? measure(runs) : null;
        },
        /** What the measurement just finished found, once; null while none is due. */
        settle,
        allowsStart(running) {
            if (running === 0) return true;
            return !probe && running < limit;
        },
        view: () => ({ limit: Number.isFinite(limit) ? limit : null, measuring: Boolean(probe) }),
    };
}

module.exports = { createRunPacer, RUN_PACER_DEFAULTS: DEFAULTS };
