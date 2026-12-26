'use strict';

// Pure helpers backing the context filter in the report view: the contexts of
// the scans a Merged scan step made ("Desktop", "Mobile"), and which scans show
// when some are picked. Picked, a merged scan shows what is in those contexts
// alone (shared/scan-group-merge.js scanInContexts), and a scan with none of
// them is hidden. No DOM; the report UI holds the live selection.

const kept = (context) => !!globalThis.A11Y_SCAN_GROUP_MERGE?.isContextKept(context);

const contextsOf = (scan) => (scan?.mergedScan === true && Array.isArray(scan.contexts) ? scan.contexts : []).filter(kept);

/** The names of the contexts that can be shown alone, in the order first met; none when there is no choice to make. */
export function collectScanContexts(scans) {
    const names = new Set((Array.isArray(scans) ? scans : []).flatMap((scan) => contextsOf(scan).map((c) => c.name)));
    return names.size > 1 ? [...names] : [];
}

/** Whether a scan, as saved or as shown, has one of the contexts picked: `names`, a Set, empty for every scan. */
export function scanMatchesContexts(scan, names) {
    if (!names || !names.size) return true;
    if (!scan) return false;
    // A merged group holds only the scans that match.
    if (scan.mergedGroup) return scan.mergedGroup.members.length > 0;
    if (scan.runContext) return names.has(scan.runContext.name);
    return contextsOf(scan).some((c) => names.has(c.name));
}
