'use strict';

/**
 * report-guide.js (shared)
 *
 * What it takes to read a report, written once in report-guide/ for two
 * readers: the chat inside the app, and the kit a download carries for any
 * agent (docs/design/report-guide-design.md). Text only one of them reads is
 * marked <chat>…</chat> or <kit>…</kit>, inline or on lines of their own.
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
        /** A file of report-guide/ as `reader` reads it. */
        api.readGuide = (name, reader) => api.forReader(fs.readFileSync(path.join(FOLDER, name), 'utf8'), reader);
        api.GUIDE_FOLDER = FOLDER;
        module.exports = api;
    } else {
        root.A11Y_REPORT_GUIDE = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {

    const READERS = ['chat', 'kit'];
    const BLOCK = /^<(chat|kit)>\r?\n([\s\S]*?)^<\/\1>(?:\r?\n|$)/gm;
    const INLINE = /<(chat|kit)>([\s\S]*?)<\/\1>/g;

    /** `text` with what is marked for `reader` kept, unmarked, and what is marked for the other left out. */
    function forReader(text, reader) {
        if (!READERS.includes(reader)) throw new Error(`No reader "${reader}": one of ${READERS.join(', ')}`);
        const pick = (_all, who, body) => (who === reader ? body : '');
        return String(text).replace(BLOCK, pick).replace(INLINE, pick);
    }

    return { READERS, forReader };
}));
