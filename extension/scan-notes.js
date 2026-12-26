'use strict';

/**
 * scan-notes.js (shared)
 *
 * What a surea11y result says beside its findings, read the same way by the
 * lab's server adapter and the extension's:
 *
 *  - notes on how a scan ran (canonical.notices), which can explain a scan
 *    that looks clean: a scope that matched nothing, a page still loading;
 *  - margins (canonical.margins): how close each measuring rule's closest
 *    pass came to its threshold;
 *  - an occurrence's details (data.details), kept for display only, and its
 *    own severity where its rule grades its findings.
 *
 * Browser: available as globalThis.A11Y_SCAN_NOTES.
 * Node:    module.exports.
 */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.A11Y_SCAN_NOTES = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {

    // ---- occurrence details ----

    // Core documents each rule's data.details fields but keeps them outside
    // its stable contract, so they are carried as plain values for display:
    // scalars and short lists of scalars, strings cut short, and reasonCode
    // left out, as the occurrence keeps it on its own.
    const MAX_DETAIL_KEYS = 12;
    const MAX_DETAIL_STRING = 200;
    const MAX_DETAIL_LIST = 10;

    function displayDetailValue(v) {
        if (typeof v === 'number') return Number.isFinite(v) ? v : null;
        if (typeof v === 'boolean') return v;
        if (typeof v === 'string') {
            const t = v.trim();
            return t ? (t.length > MAX_DETAIL_STRING ? t.slice(0, MAX_DETAIL_STRING - 1) + '…' : t) : null;
        }
        return null;
    }

    function normalizeOccurrenceDetails(details) {
        if (!details || typeof details !== 'object' || Array.isArray(details)) return null;
        const out = {};
        let count = 0;
        for (const [key, raw] of Object.entries(details)) {
            if (count >= MAX_DETAIL_KEYS) break;
            if (key === 'reasonCode') continue;
            let value;
            if (Array.isArray(raw)) {
                const items = raw.slice(0, MAX_DETAIL_LIST).map(displayDetailValue);
                if (!items.length || items.some((x) => x === null)) continue;
                value = items;
            } else {
                value = displayDetailValue(raw);
                if (value === null) continue;
            }
            out[key] = value;
            count += 1;
        }
        return count ? out : null;
    }

    /** The shadow hosts leading to an occurrence in a shadow tree, or null. */
    function shadowHostsOf(occ) {
        return occ && Array.isArray(occ.shadowHostSelectors) && occ.shadowHostSelectors.length
            ? occ.shadowHostSelectors.map(String)
            : null;
    }

    // ---- a finding's own severity ----

    const SEVERITY_RANK = { minor: 1, moderate: 2, serious: 3, critical: 4 };

    /**
     * A graded finding's own severity (core 1.20): `severity`, its rule's own
     * as `ruleSeverity` where a profile gave another, and the criterion it
     * meets as `severityBasis` { key, why }. Null where the rule grades none.
     */
    function occurrenceSeverityOf(occ) {
        const severity = occ && SEVERITY_RANK[occ.severity] ? occ.severity : null;
        if (!severity) return null;
        const out = { severity };
        if (SEVERITY_RANK[occ.ruleSeverity] && occ.ruleSeverity !== severity) out.ruleSeverity = occ.ruleSeverity;
        const basis = occ.severityBasis;
        if (basis && typeof basis === 'object' && typeof basis.key === 'string' && basis.key.trim()) {
            out.severityBasis = { key: basis.key.trim() };
            if (typeof basis.why === 'string' && basis.why.trim()) out.severityBasis.why = basis.why.trim();
        }
        return out;
    }

    /**
     * An element two checks of a rollup flagged: the higher of their own
     * severities, or none, so the finding's applies, where either has none.
     */
    function mergeOccurrenceSeverity(base, other) {
        const own = occurrenceSeverityOf(base);
        const theirs = occurrenceSeverityOf(other);
        delete base.severity;
        delete base.ruleSeverity;
        delete base.severityBasis;
        if (!own || !theirs) return base;
        return Object.assign(base, SEVERITY_RANK[theirs.severity] > SEVERITY_RANK[own.severity] ? theirs : own);
    }

    // ---- notes on how a scan ran ----

    /**
     * Notes on how core resolved the scan's scope (result.contextMatch). A
     * scope that matches nothing is scanned as nothing, so every rule is not
     * applicable and the scan would look clean.
     */
    function contextMatchNotices(contextMatch, contextSelector, engineId) {
        if (!contextMatch || typeof contextMatch !== 'object') return [];
        const unmatched = Array.isArray(contextMatch.unmatchedSelectors) ? contextMatch.unmatchedSelectors.map(String) : [];
        if (contextMatch.elementCount === 0) {
            return [{
                engineId,
                code: 'context-unmatched',
                // Its values, for a reader that writes the note in another language.
                params: { scope: JSON.stringify(contextSelector || unmatched.join(', ')) },
                message: 'surea11y scanned nothing: the scan scope ' + JSON.stringify(contextSelector || unmatched.join(', '))
                    + ' matched no element on the page.'
            }];
        }
        if (unmatched.length) {
            return [{
                engineId,
                code: 'context-partly-unmatched',
                params: { selectors: unmatched.map((sel) => JSON.stringify(sel)).join(', ') },
                message: 'Part of the scan scope matched no element, so surea11y did not scan it: '
                    + unmatched.map((sel) => JSON.stringify(sel)).join(', ') + '.'
            }];
        }
        return [];
    }

    /**
     * A note saying what was still loading when the page was scanned
     * (core's waitForPageReady result), or null when it was ready.
     */
    function readinessNotice(readiness) {
        if (!readiness || readiness.ready) return null;
        const p = readiness.pending || {};
        const what = [];
        if (p.load) what.push('the page itself');
        if (p.fonts) what.push('web fonts');
        if (p.images) what.push(`${p.images} ${p.images === 1 ? 'image' : 'images'}`);
        if (p.domChanging) what.push('changes to the page');
        if (!what.length) return null;
        const list = what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what[what.length - 1]}` : what[0];
        return {
            engineId: null,
            code: 'page-not-ready',
            params: { load: !!p.load, fonts: !!p.fonts, images: Number(p.images) || 0, domChanging: !!p.domChanging, waitedMs: Math.round(readiness.waitedMs || 0) },
            message: `The page was still loading when it was scanned (${list}, after waiting ${Math.round(readiness.waitedMs || 0)} ms). `
                + 'Layout and contrast results may differ on a scan taken once it has loaded.'
        };
    }

    /**
     * A page its server answered with an error (HTTP 4xx or 5xx), scanned as
     * it came: the report says so, as an error page was taken for the page
     * meant. `response` is { url, status, statusText } of the page's own
     * document; it counts only when it is the page scanned (same address,
     * its #fragment aside). null otherwise.
     */
    function httpErrorNotice(response, pageUrl) {
        if (!response || !(response.status >= 400)) return null;
        const bare = (u) => String(u || '').split('#')[0];
        if (pageUrl && bare(response.url) !== bare(pageUrl)) return null;
        const text = response.statusText ? ` (${response.statusText})` : '';
        return {
            engineId: null,
            code: 'http-error',
            message: `The server answered HTTP ${response.status}${text} for this page: what was scanned is the page it sent with that error, `
                + 'which may not be the page meant. Error pages need to be accessible too; if this one was not expected, check the address and that the site was up.'
        };
    }

    /**
     * A page with more elements than the scan step's threshold (Note pages
     * with more elements than, 25,000 unless it says), scanned in full: a
     * note that it is large and how long its scan took, or null.
     */
    function largePageNotice(elements, threshold, durationMs) {
        if (!(elements >= threshold)) return null;
        const n = (x) => Math.round(x).toLocaleString('en-US');
        const took = Number.isFinite(durationMs) ? `, which took ${durationMs >= 10000 ? `${Math.round(durationMs / 1000)} s` : `${(durationMs / 1000).toFixed(1)} s`}` : '';
        return {
            engineId: null,
            code: 'large-page',
            message: `This page has ${n(elements)} elements, more than ${n(threshold)}. It was scanned in full${took}. `
                + 'To make its scans faster, scan the part that matters (Include selectors), or leave out a long list or table (Exclude selectors).'
        };
    }

    /**
     * A scan of a page Set language asked for one language that declares
     * another (its html lang): the site may not have followed the step, so
     * the results may be for other content than the reader expects. Compared
     * by language alone (es-ES and es-MX are both Spanish); a page that
     * declares none is left to the rules that check for it.
     */
    function languageNotice(language) {
        const requested = language && String(language.requested || '').trim();
        const declared = language && String(language.declared || '').trim();
        if (!requested || !declared) return null;
        const base = (t) => t.split(/[-_]/)[0].toLowerCase();
        if (base(requested) === base(declared)) return null;
        // "English" for lang="en", or the tag as it is where it has no name.
        let name = declared;
        try {
            name = new Intl.DisplayNames(['en'], { type: 'language' }).of(declared) || declared;
        } catch { name = declared; }
        return {
            engineId: null,
            code: 'language-mismatch',
            message: `This scan was taken with the language set to ${requested} (Set language), but the page says it is in ${name} (lang="${declared}"): `
                + `the site may not have followed it, so these results may be for its ${name} version. `
                + 'A site can keep its language in a cookie, an account setting or its address (such as /en/), or pick it by location.'
        };
    }

    /**
     * Whether Chrome would ever move this host to https on its own: never a
     * local or private name (localhost, an IP address, a name with no dot, a
     * reserved test name), so a page there scanned over http is no change.
     */
    function isPublicHost(hostname) {
        const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
        if (!host || !host.includes('.')) return false;
        if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return false;
        return !/(^|\.)(localhost|test|example|invalid|local|internal|home\.arpa)$/.test(host);
    }

    /**
     * A page opened over http on a public site, the first time in a run that
     * the site's origin was (`noted`, a Set the caller keeps for the run): the
     * site did not send it to https. Chrome used to move such an address to
     * https itself, now turned off (a11y-runner.js BROWSER_ARGS), so an
     * earlier run may have scanned the https version. Read from the address
     * the page ended at: no request is sent to find out about https. null for
     * an https page, a local one, or an origin already noted.
     */
    function plainHttpNotice(pageUrl, noted) {
        let u;
        try { u = new URL(String(pageUrl || '')); } catch { return null; }
        if (u.protocol !== 'http:' || !isPublicHost(u.hostname)) return null;
        if (noted && noted.has(u.origin)) return null;
        if (noted) noted.add(u.origin);
        return {
            engineId: null,
            code: 'opened-over-http',
            params: { origin: u.origin },
            message: `Opened over http: ${u.origin} did not redirect to https, so its pages were scanned over http. `
                + 'Earlier runs may have scanned its https version, as the browser used to move http addresses to https itself. '
                + 'To scan the https version, start at an https:// address; to have the browser try https first again, '
                + 'set Plain http addresses to Try https first in the run settings.'
        };
    }

    // ---- margins ----

    /**
     * Each measuring rule's margin in a core result, as [{ ruleId, title,
     * measure, unit, limit, threshold, value, headroom, measuredCount,
     * selector, structuralPath, shadowHostSelectors, context }], sorted by
     * rule id, as core's getMargins gives them. `titleOf(ruleId)` names the
     * rule; without one the id stands in.
     */
    function collectMargins(checksResults, titleOf) {
        const list = Array.isArray(checksResults) ? checksResults : [];
        const out = [];
        for (const r of list) {
            const m = r && r.margin;
            if (!m || typeof m !== 'object' || !r.ruleId) continue;
            if (!Number.isFinite(m.value) || !Number.isFinite(m.threshold) || !Number.isFinite(m.headroom)) continue;
            let title = null;
            try { title = typeof titleOf === 'function' ? titleOf(r.ruleId) : null; } catch { title = null; }
            out.push({ ruleId: r.ruleId, ...m, title: title || r.ruleId });
        }
        return out.sort((a, b) => (a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0));
    }

    return {
        normalizeOccurrenceDetails,
        shadowHostsOf,
        occurrenceSeverityOf,
        mergeOccurrenceSeverity,
        contextMatchNotices,
        readinessNotice,
        largePageNotice,
        httpErrorNotice,
        languageNotice,
        isPublicHost,
        plainHttpNotice,
        collectMargins,
    };
}));
