'use strict';

// Lines up the scans of several runs of one site page by page, so a strip per
// run can put the same page in the same column: the comparison's "lined up by
// page" view of where the failures are.
//
// A page is known by its address and its name. Parts of the address that
// differ from run to run but are fixed within each run (a version folder such
// as /ui-sdk/22.0.0/, a staging host) are left out first, so the runs can
// meet at all. A page whose address changed between runs is then found by its
// name, and a page renamed by its address, when either is unique. Every page
// any run scanned gets a column, in the order the runs scanned them: a page
// one run adds goes after the page that run scanned before it.
//
// Browser: available as globalThis.A11Y_SCAN_ALIGNMENT.
// Node:    module.exports.

(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module && module.exports) module.exports = api;
    else root.A11Y_SCAN_ALIGNMENT = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {

    // When lining up is worth showing: most columns are pages every run
    // scanned, and the runs scanned them in much the same order.
    const THRESHOLDS = { sharedShare: 0.5, orderShare: 0.8 };

    // An address as segments: its host, then each folder of its path. What
    // follows the path (query, hash) stays whole, as the page's own part.
    function partsOf(url) {
        const raw = String(url || '');
        try {
            const u = new URL(raw);
            const tail = u.search + u.hash;
            return { segs: [u.host, ...u.pathname.split('/').filter(Boolean)], tail, trail: u.pathname.endsWith('/') };
        } catch (e) {
            const m = /^([^?#]*)(.*)$/.exec(raw);
            return { segs: m[1].split('/').filter(Boolean), tail: m[2], trail: m[1].endsWith('/') };
        }
    }

    // The leading segments every scan of a run shares.
    function commonLead(list) {
        if (!list.length) return 0;
        let n = Math.min(...list.map((p) => p.segs.length));
        for (const p of list) {
            let k = 0;
            while (k < n && p.segs[k] === list[0].segs[k]) k++;
            n = k;
        }
        return n;
    }

    /**
     * The segment positions to leave out: within the lead every run's scans
     * share, those where the runs differ. With one run, or with runs that
     * share no lead, none.
     */
    function varyingSegments(runsParts) {
        const withScans = runsParts.filter((list) => list.length > 1);
        if (withScans.length < 2) return [];
        const lead = Math.min(...withScans.map(commonLead));
        const out = [];
        for (let k = 0; k < lead; k++) {
            const values = withScans.map((list) => list[0].segs[k]);
            if (new Set(values).size > 1) out.push({ position: k, values });
        }
        return out;
    }

    function pathKey(parts, masked) {
        const segs = parts.segs.map((s, k) => (masked.has(k) ? '*' : s));
        return segs.join('/') + (parts.trail ? '/' : '') + parts.tail;
    }

    // Longest run of columns in increasing order: how much of a run's order
    // agrees with the order of the columns.
    function inOrder(seq) {
        const tails = [];
        for (const v of seq) {
            let lo = 0, hi = tails.length;
            while (lo < hi) {
                const m = (lo + hi) >> 1;
                if (tails[m] < v) lo = m + 1; else hi = m;
            }
            tails[lo] = v;
        }
        return tails.length;
    }

    function countBy(list, keyOf) {
        const m = new Map();
        for (const x of list) {
            const k = keyOf(x);
            m.set(k, (m.get(k) || 0) + 1);
        }
        return m;
    }

    /**
     * runs: [{ scans: [{ url, label }] }], each run's scans in its own order.
     * Returns:
     *   columns    [{ label, path, runs }], every page any run scanned, in order;
     *              `runs` is how many runs scanned it.
     *   placement  per run, per scan, the column it sits in.
     *   ignored    [{ position, values }]: the address parts left out, with
     *              each run's value.
     *   stats      { columns, inEvery, byName, byAddress, perRun: [{ scans, gaps, added }],
     *              sharedShare, orderShare }
     *   fits       whether lining up is worth showing (THRESHOLDS).
     */
    function alignRuns(runs) {
        const list = (Array.isArray(runs) ? runs : []).map((r) => (Array.isArray(r && r.scans) ? r.scans : []));
        const parts = list.map((scans) => scans.map((s) => partsOf(s && s.url)));
        const ignored = varyingSegments(parts);
        const masked = new Set(ignored.map((x) => x.position));

        // Each scan's page: its address without the parts left out, and its
        // name. A page scanned twice in one run (one address, one name) is
        // told apart by its turn.
        const items = list.map((scans, r) => {
            const seen = new Map();
            return scans.map((s, i) => {
                const path = pathKey(parts[r][i], masked);
                const label = typeof (s && s.label) === 'string' ? s.label.trim() : '';
                const base = `${path}\u0000${label}`;
                const turn = seen.get(base) || 0;
                seen.set(base, turn + 1);
                return { i, path, label, key: `${base}\u0000${turn}`, col: null };
            });
        });

        const columns = [];
        let byName = 0, byAddress = 0;
        items.forEach((run, r) => {
            const taken = new Set();
            const byKey = new Map(columns.map((c, k) => [c.key, k]));
            for (const it of run) {
                const k = byKey.get(it.key);
                if (k !== undefined && !taken.has(k)) { it.col = columns[k]; taken.add(k); }
            }
            // The rest by name, then by address, where that one value picks
            // one page on each side and the column has no page of this run.
            const fallback = (field) => {
                const mine = countBy(run, (x) => x[field]);
                const theirs = countBy(columns, (c) => c[field]);
                let n = 0;
                for (const it of run) {
                    if (it.col || !it[field] || mine.get(it[field]) !== 1 || theirs.get(it[field]) !== 1) continue;
                    const k = columns.findIndex((c) => c[field] === it[field]);
                    if (k >= 0 && !taken.has(k)) { it.col = columns[k]; taken.add(k); n++; }
                }
                return n;
            };
            if (r > 0) {
                byName += fallback('label');
                byAddress += fallback('path');
            }
            // New pages, each after the page this run scanned before it.
            let prev = null;
            for (const it of run) {
                if (!it.col) {
                    const col = { key: it.key, label: it.label, path: it.path };
                    const at = prev ? columns.indexOf(prev) + 1 : 0;
                    columns.splice(at, 0, col);
                    it.col = col;
                }
                prev = it.col;
            }
        });

        const index = new Map(columns.map((c, k) => [c, k]));
        const placement = items.map((run) => run.map((it) => index.get(it.col)));
        const present = columns.map(() => 0);
        placement.forEach((cols) => new Set(cols).forEach((k) => present[k]++));
        const inEvery = present.filter((n) => n === list.length).length;
        const firstCols = new Set(placement[0] || []);
        const perRun = placement.map((cols, r) => ({
            scans: cols.length,
            gaps: columns.length - new Set(cols).size,
            added: r === 0 ? 0 : cols.filter((k) => !firstCols.has(k)).length,
            inOrder: cols.length ? inOrder(cols) / cols.length : 1,
        }));
        const sharedShare = columns.length ? inEvery / columns.length : 0;
        const orderShare = perRun.length ? Math.min(...perRun.map((p) => p.inOrder)) : 0;
        return {
            columns: columns.map((c, k) => ({ label: c.label, path: c.path, runs: present[k] })),
            placement,
            ignored,
            stats: { columns: columns.length, inEvery, byName, byAddress, perRun, sharedShare, orderShare },
            fits: list.length >= 2 && sharedShare >= THRESHOLDS.sharedShare && orderShare >= THRESHOLDS.orderShare,
        };
    }

    return { THRESHOLDS, alignRuns, varyingSegments, partsOf };
}));
