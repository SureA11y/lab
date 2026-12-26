'use strict';

/**
 * report-guide.js (shared)
 *
 * What it takes to read a report, written once in report-guide/ for two
 * readers: the chat inside the app, and the kit a download carries for any
 * agent (docs/design/report-guide-design.md). Text only one of them reads is
 * marked <chat>…</chat> or <kit>…</kit>, inline or on lines of their own; the
 * kit's text only a zip or only a single file has, <zip>…</zip> or
 * <single>…</single>; a comparison's text only for reports in an order, or
 * only for variants, <ordered>…</ordered> or <variants>…</variants>.
 *
 * Browser: available as globalThis.A11Y_REPORT_GUIDE.
 * Node:    module.exports, with readGuide to read a file of it.
 */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        const api = factory();
        const fs = require('fs');
        const path = require('path');
        const FOLDER = path.join(__dirname, 'report-guide');
        /** A file of report-guide/ as `reader` reads it, in `where` (a place, or several marks). */
        api.readGuide = (name, reader, where) => api.forReader(fs.readFileSync(path.join(FOLDER, name), 'utf8'), reader, where);
        api.GUIDE_FOLDER = FOLDER;
        module.exports = api;
    } else {
        root.A11Y_REPORT_GUIDE = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {

    const READERS = ['chat', 'kit'];
    const PLACES = ['zip', 'single'];
    const KINDS = ['ordered', 'variants'];
    const MARKS = [...READERS, ...PLACES, ...KINDS];
    const BLOCK = /^<(chat|kit|zip|single|ordered|variants)>\r?\n([\s\S]*?)^<\/\1>(?:\r?\n|$)/gm;
    const INLINE = /<(chat|kit|zip|single|ordered|variants)>([\s\S]*?)<\/\1>/g;

    /**
     * `text` with what is marked for `reader`, and for `where` (a zip or a
     * single file, and for a comparison its kind), kept unmarked, and the rest
     * of what is marked left out.
     */
    function forReader(text, reader, where = 'zip') {
        if (!READERS.includes(reader)) throw new Error(`No reader "${reader}": one of ${READERS.join(', ')}`);
        const active = [].concat(where);
        for (const mark of active) if (![...PLACES, ...KINDS].includes(mark)) throw new Error(`No place "${mark}": one of ${[...PLACES, ...KINDS].join(', ')}`);
        const pick = (_all, mark, body) => (mark === reader || active.includes(mark) ? body : '');
        let out = String(text);
        for (let before = null; before !== out;) {
            before = out;
            out = out.replace(BLOCK, pick).replace(INLINE, pick);
        }
        return out;
    }

    return { KINDS, MARKS, PLACES, READERS, forReader };
}));
