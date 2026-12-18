'use strict';

/**
 * The W3C's Understanding page of a WCAG criterion, for the chat to give the
 * reader: it cannot open pages itself. The address is the criterion's title,
 * as the procedures have it, in the W3C's form.
 */

const { proceduresForRequirements } = require('../procedures');

const BASE = 'https://www.w3.org/WAI/WCAG22/Understanding/';
// Removed from WCAG 2.2: its page is 2.1's.
const FIXED = { '4.1.1': 'https://www.w3.org/WAI/WCAG21/Understanding/parsing.html' };

const slugOf = (title) => String(title).toLowerCase().replace(/[(),]/g, '').trim().replace(/\s+/g, '-');

function createUnderstanding(procedures = proceduresForRequirements) {
    const known = new Map();
    /** The page's address, or null for what is not a WCAG criterion. */
    return function understandingUrl(criterion) {
        const id = String(criterion || '');
        if (!/^\d\.\d{1,2}\.\d{1,2}$/.test(id)) return null;
        if (FIXED[id]) return FIXED[id];
        if (!known.has(id)) {
            let title = null;
            try { title = procedures(id).procedures?.[id]?.title || null; } catch { /* no procedures installed */ }
            known.set(id, title ? `${BASE}${slugOf(title)}.html` : null);
        }
        return known.get(id);
    };
}

module.exports = { createUnderstanding, slugOf, understandingUrl: createUnderstanding() };
