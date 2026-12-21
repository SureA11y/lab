'use strict';

/**
 * Which saved result came before another, for "compare with the previous"
 * (docs/design/saved-library-design.md §6): the latest earlier one run from
 * the same workflow, or from the same result, as their `origin` says. No DOM.
 */

const when = (entry) => Date.parse(entry.ranAt || entry.savedAt) || 0;
const runsIn = (entry) => (entry.kind === 'report' ? 1 : (entry.kind === 'batch' ? entry.summary?.runs || 0 : 0));

/** Whether a workflow or a result is of one run, so all run from it are the same subject. */
const isOne = (entry) => (entry.kind === 'workflow' ? !entry.summary?.rows : runsIn(entry) === 1);

/** The ids an entry comes from, itself first; the last may be of one deleted since. */
function* lineOf(entry, byId) {
    const seen = new Set();
    for (let id = entry.id; id && !seen.has(id); id = (id === entry.id ? entry : byId.get(id))?.origin) {
        seen.add(id);
        yield id;
    }
}

/** The first of `ids` that `held` has, or null. */
function firstIn(ids, held) {
    for (const id of ids) if (held.has(id)) return id;
    return null;
}

/**
 * Finds the entry before a result among `entries`: `find(result)` gives it, or
 * null. `result` is an entry, or a queue's batch as one: `{ kind: 'batch',
 * origin, ranAt, workflow, summary: { runs } }`. A single run is matched with
 * single runs, and a batch of several with batches. Made once per list: what
 * it reads of each entry serves every search.
 */
export function previousFinder(entries) {
    const byId = new Map(entries.map((e) => [e.id, e]));
    const latestFirst = entries.filter(runsIn).map((entry) => ({entry, at: when(entry), one: runsIn(entry) === 1})).sort((a, b) => b.at - a.at);
    return function find(result) {
        if (!runsIn(result)) return null;
        const one = runsIn(result) === 1;
        const mine = new Set(lineOf({id: '(this)', ...result}, byId));
        const before = when(result);
        return latestFirst.find(({entry, at, one: single}) => {
            if (at >= before || single !== one || entry.id === result.id) return false;
            const shared = firstIn(lineOf(entry, byId), mine);
            if (!shared) return false;
            // Runs of a batch share its origin and are different subjects.
            const source = byId.get(shared);
            return !one || (source && isOne(source)) || entry.workflow === result.workflow;
        })?.entry || null;
    };
}

/** The run of a batch that is the same row as `run` of another: by name, else by its address when only one has it. */
export function matchingRun(run, runs) {
    const able = runs.filter((r) => r.file);
    const named = able.filter((r) => r.name === run.name);
    if (named.length) return named.find((r) => r.url === run.url) || named[0];
    const there = run.url ? able.filter((r) => r.url === run.url) : [];
    return there.length === 1 ? there[0] : null;
}
