'use strict';

/**
 * report-digest.js (shared)
 *
 * A report as the chat's agent reads it (docs/design/report-chat-design.md):
 * the failures and the questions for a person of the scans in view, without
 * the passes, the rule catalogue, the metrics and the pictures that make most
 * of a report's size. Texts that repeat are kept once, in `texts`.
 *
 * Browser: available as globalThis.A11Y_REPORT_DIGEST.
 * Node:    module.exports.
 */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./issue-dispersion.js'), require('./report-scan.js'), require('./wcag-criteria.js'));
    } else {
        root.A11Y_REPORT_DIGEST = factory(root.A11Y_ISSUE_DISPERSION, root.A11Y_REPORT_SCAN, root.A11Y_WCAG_CRITERIA);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (dispersion, reportScan, criteria) {

    const MAX_HTML = 1500;
    const SEVERITIES = ['critical', 'serious', 'moderate', 'minor'];
    const rank = (s) => { const at = SEVERITIES.indexOf(s); return at < 0 ? SEVERITIES.length : at; };
    const list = (v) => (Array.isArray(v) ? v : []);
    const text = (v) => (typeof v === 'string' ? v.trim() : '');

    function outcomeOf(occ, finding) {
        return text(occ && (occ.occurrenceOutcome || occ.outcome)) || text(finding.outcome);
    }

    function targetOf(occ) {
        return list(occ.target).length ? occ.target.flat().join(' ') : text(occ.target);
    }

    // A finding as the app keeps it has its WCAG criteria in `wcag` and its
    // EN 301 549 clauses in `en301549`, and only other standards' mappings.
    function standardsOf(finding) {
        const mappings = list(finding.standards?.normativeMappings);
        const has = (standard) => mappings.some((m) => m?.standard === standard);
        const wcag = has('WCAG') ? [] : list(finding.wcag?.sc).map((sc) => text(sc?.ref ?? sc)).filter(Boolean).map((sc) => {
            const level = criteria.criterionBySc(sc)?.level;
            return `WCAG ${sc}${level ? ` (${level})` : ''}`;
        });
        const en = has('EN 301 549') ? [] : list(finding.en301549).map((e) => text(e?.clause)).filter(Boolean).map((clause) => `EN 301 549 ${clause}`);
        const out = mappings.map((m) => `${m.standard} ${m.requirement}${m.level ? ` (${m.level})` : ''}`);
        return [...new Set([...wcag, ...en, ...out])];
    }

    function profilesOf(scan) {
        return list(reportScan.scanProfiles(scan)).map((p) => text(p?.label) || text(p?.id)).filter(Boolean);
    }

    /** Keeps each text once: { texts, keep(value) -> its index }. */
    function textKeeper() {
        const texts = [];
        const at = new Map();
        const keep = (value) => {
            if (!value) return undefined;
            if (!at.has(value)) { at.set(value, texts.length); texts.push(value); }
            return at.get(value);
        };
        return { texts, keep };
    }

    const severityOf = (occ, finding) => text(occ.severity) || text(finding.severity) || 'unknown';

    /** The address of the element's picture, or ''. */
    const pictureOf = (occ) => text(occ.elementScreenshot?.url);

    /** What an occurrence says of its element. */
    function detailsOf(occ, finding, keep) {
        const html = text(occ.html);
        return {
            severity: severityOf(occ, finding),
            target: targetOf(occ),
            html: keep(html.length > MAX_HTML ? `${html.slice(0, MAX_HTML)}…` : html),
            what: keep(text(occ.failureSummary)),
            hint: keep(text(occ.hint)),
            why: keep(text(occ.severityBasis?.why)),
            ...(occ.howToCheck ? { check: keep(JSON.stringify(occ.howToCheck)) } : {}),
            ...(text(occ.lean?.toward) ? { lean: occ.lean.toward } : {}),
            ...(pictureOf(occ) ? { picture: true } : {}),
        };
    }

    /**
     * `scans` are the ones in view, as they are shown; `about` is { title, url,
     * date }; `pictures`, a Map, gets the address of each picture by finding id.
     */
    function buildReportDigest(scans, about = {}, pictures = new Map()) {
        const { texts, keep } = textKeeper();
        const seen = new Map();
        const uniqueId = (id) => {
            const n = (seen.get(id) || 0) + 1;
            seen.set(id, n);
            return n === 1 ? id : `${id}-${n}`;
        };

        const rules = new Map();
        const findings = [];
        const shownScans = list(scans).filter(Boolean).map((scan, index) => {
            const id = text(scan.id) || text(scan.scanId) || `scan-${index + 1}`;
            const counts = { fail: 0, cantTell: 0 };
            for (const finding of list(scan.canonical?.findings)) {
                const ruleId = text(finding.ruleId) || text(finding.id);
                const add = (outcome, severity, n) => {
                    counts[outcome] += n;
                    const key = `${outcome} ${ruleId}`;
                    let rule = rules.get(key);
                    if (!rule) {
                        rule = { id: ruleId, outcome, title: text(finding.title), severity, standards: standardsOf(finding), count: 0, scans: new Set() };
                        rules.set(key, rule);
                    }
                    rule.count += n;
                    rule.scans.add(id);
                    if (rank(severity) < rank(rule.severity)) rule.severity = severity;
                };
                const occurrences = list(finding.occurrences);
                for (const occ of occurrences) {
                    const outcome = outcomeOf(occ, finding);
                    if (outcome !== 'fail' && outcome !== 'cantTell') continue;
                    add(outcome, severityOf(occ, finding), 1);
                    const page = text(occ.pageUrl);
                    const findingId = uniqueId(text(occ.occurrenceId) || `occ_${findings.length + 1}`);
                    if (pictureOf(occ)) pictures.set(findingId, pictureOf(occ));
                    findings.push({
                        id: findingId, rule: ruleId, outcome, scan: id,
                        ...(page && page !== text(scan.url) ? { page } : {}),
                        ...detailsOf(occ, finding, keep),
                    });
                }
                // Found but not listed one by one by the engine, or with no element at all.
                const unlisted = Number(finding.unlisted) || 0;
                const own = text(finding.outcome);
                if (own !== 'fail' && own !== 'cantTell') continue;
                const severity = text(finding.severity) || 'unknown';
                if (unlisted > 0 && occurrences.length) add(own, severity, unlisted);
                if (!occurrences.length) {
                    add(own, severity, 1);
                    findings.push({ id: uniqueId(`occ_${findings.length + 1}`), rule: ruleId, outcome: own, severity, scan: id, target: '', what: keep(text(finding.description) || text(finding.title)) });
                }
            }
            return {
                id, label: text(scan.label), url: text(scan.url), profiles: profilesOf(scan),
                failures: counts.fail, cantTell: counts.cantTell,
                ...(scan.skipped ? { skipped: true } : {}),
            };
        });

        const spread = dispersion.analyseDispersion(list(scans));
        const kindOf = new Map(spread.enoughData ? spread.rules.map((r) => [r.ruleId, r.kind]) : []);
        const ruleRows = [...rules.values()]
            .map((r) => ({ ...r, scans: r.scans.size, ...(r.outcome === 'fail' && kindOf.has(r.id) ? { spread: kindOf.get(r.id) } : {}) }))
            .sort((a, b) => (a.outcome === b.outcome ? rank(a.severity) - rank(b.severity) || b.count - a.count : a.outcome === 'fail' ? -1 : 1));
        const total = (outcome) => ruleRows.filter((r) => r.outcome === outcome).reduce((n, r) => n + r.count, 0);

        return {
            version: 1,
            title: text(about.title), url: text(about.url), date: text(about.date),
            totals: { scans: shownScans.length, failures: total('fail'), cantTell: total('cantTell') },
            ...(spread.enoughData ? { pattern: spread.pattern } : {}),
            scans: shownScans, rules: ruleRows, findings, texts,
        };
    }

    return { pictureOf, buildReportDigest, rank, textKeeper, detailsOf, standardsOf };
}));
