'use strict';

/**
 * report-kit.js (shared)
 *
 * What a report's download carries for whoever reads it without the app
 * (docs/design/report-guide-design.md): HOW-TO-READ for people, and AGENTS.md
 * and agent/ for any agent or tool. Written from report-guide/, filled from
 * the report it goes with.
 *
 * Browser: available as globalThis.A11Y_REPORT_KIT.
 * Node:    module.exports.
 */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./report-guide.js'), require('./report-digest.js'), require('./digest-text.js'),
            require('./plain-language.js'), require('./wcag-criteria.js'), require('./report-schemas.js'));
    } else {
        root.A11Y_REPORT_KIT = factory(root.A11Y_REPORT_GUIDE, root.A11Y_REPORT_DIGEST, root.A11Y_DIGEST_TEXT,
            root.A11Y_PLAIN_LANGUAGE, root.A11Y_WCAG_CRITERIA, root.A11Y_REPORT_SCHEMAS);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (guide, reportDigest, digestText, plain, criteria, schemas) {

    /** The report-guide/ files the kit is written from. */
    const SOURCES = ['how-to-read.md', 'agents.md', 'skill.md', 'rules.md', 'criteria.md', 'explain-results.md', 'prioritise-fixes.md', 'next-steps.md', 'reading-the-json.md'];

    // report.md stays readable in one go by an agent: past these, findings
    // are given a line each, then left to the JSON.
    const MAX_FAILURES_CHARS = 200_000;
    const MAX_CANT_TELL_CHARS = 100_000;

    const { count } = digestText;
    const FIELD = /\{\{(\w+)\}\}/g;

    function fill(text, fields, file) {
        return text.replace(FIELD, (_all, name) => {
            if (!(name in fields)) throw new Error(`${file}: no field "${name}"`);
            return fields[name];
        });
    }

    const withoutHeader = (text) => text.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/, '').trim();

    /** The WCAG criteria in a digest rule's standards: "WCAG 1.1.1 (A)", or "EN 301 549 9.1.1.1", the web clause that is WCAG 1.1.1. */
    const criteriaOfRule = (rule) => [...new Set((rule.standards || []).map((s) => /^WCAG (\d\.\d{1,2}\.\d{1,2})\b/.exec(s)?.[1]
        || /^EN 301 549 9\.(\d\.\d{1,2}\.\d{1,2})$/.exec(s)?.[1]).filter(Boolean))];

    /** Each criterion with failures or can't-tell results, most failures first; the rules with no WCAG criterion as one. */
    function criteriaOf(digest) {
        const by = new Map();
        for (const rule of digest.rules.filter((r) => r.outcome === 'fail' || r.outcome === 'cantTell')) {
            const scs = criteriaOfRule(rule);
            for (const sc of scs.length ? scs : [null]) {
                const entry = by.get(sc) || by.set(sc, { sc, fail: 0, cantTell: 0, rules: [] }).get(sc);
                entry[rule.outcome] += rule.count;
                if (!entry.rules.some((r) => r.id === rule.id)) entry.rules.push(rule);
            }
        }
        const order = (a, b) => b.fail - a.fail || b.cantTell - a.cantTell || String(a.sc).localeCompare(String(b.sc), 'en', { numeric: true });
        return [...by.values()].sort(order).map((entry) => {
            const known = entry.sc && entry.rules.map((r) => r.id).find((id) => plain.isKnown(id, entry.sc));
            const words = entry.sc ? plain.plainFor(known || '', entry.sc) : null;
            return { ...entry, criterion: entry.sc && criteria.criterionBySc(entry.sc), words: words !== plain.UNKNOWN ? words : null, url: entry.sc && criteria.understandingUrl(entry.sc) };
        });
    }

    const here = (e) => [e.fail ? count(e.fail, 'failure') : '', e.cantTell ? `${count(e.cantTell, 'result')} for a person to decide` : ''].filter(Boolean).join(', ');
    const nameOf = (e) => (e.criterion ? `WCAG ${e.sc} ${e.criterion.title} (${e.criterion.level})` : `WCAG ${e.sc}`);

    function criteriaList(list) {
        if (!list.length) return 'The scans found no failures, and nothing for a person to decide. That does not mean the site is accessible: see the next section.';
        return list.map((e) => (e.sc
            ? `- **${e.words ? e.words.name : e.criterion?.title || e.sc}** (WCAG ${e.sc}${e.criterion ? `, ${e.criterion.title}, level ${e.criterion.level}` : ''}). ${e.words ? `${e.words.impact} ` : ''}Here: ${here(e)}.`
            : `- **Checks no WCAG criterion asks for** (good practice, or another standard's requirements): ${e.rules.map((r) => r.title).join('; ')}. Here: ${here(e)}.`)).join('\n');
    }

    function criteriaSections(list) {
        if (!list.length) return 'None: the scans found no failures, and nothing for a person to decide.';
        return list.map((e) => [
            `## ${e.sc ? nameOf(e) : 'Checks no WCAG criterion asks for'}`, '',
            ...(e.words ? [`- What fails: ${e.words.name}.`, `- Who it affects: ${e.words.impact}`] : []),
            `- Here: ${here(e)}.`,
            `- Rules: ${e.rules.map((r) => `${r.id} (${r.title})`).join('; ')}.`,
            ...(e.url ? [`- Understanding page: ${e.url}`] : []),
        ].join('\n')).join('\n\n');
    }

    /** The first findings whose text fits in `max`, by halves. */
    function fitting(write, findings, max) {
        let lo = 0;
        let hi = findings.length;
        while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            if (write(findings.slice(0, mid)).length <= max) lo = mid;
            else hi = mid - 1;
        }
        return findings.slice(0, lo);
    }

    const LINE_FORMAT = 'Each line: occurrenceId | outcome | severity | rule | scan | element | what is wrong.';

    function findingsPart(digest, findings, { title, max, whole }) {
        if (!findings.length) return '';
        const all = whole ? digestText.findingTexts(digest, findings) : '';
        if (all && all.length <= max) return `## ${title}, whole\n\n${all}`;
        const lines = (some) => digestText.findingLines(digest, some);
        const shown = fitting(lines, findings, max);
        const rest = findings.length - shown.length;
        return [`## ${title}, a line each`, '', LINE_FORMAT, '', lines(shown),
            ...(rest ? ['', `${rest} more not listed here: they are in the JSON (reading-the-json.md).`] : [])].join('\n');
    }

    function reportMd(digest) {
        return [
            '# The report in words', '', digestText.outlineOf(digest), '',
            findingsPart(digest, digest.findings.filter((f) => f.outcome === 'fail'), { title: 'Every failure', max: MAX_FAILURES_CHARS, whole: true }),
            findingsPart(digest, digest.findings.filter((f) => f.outcome === 'cantTell'), { title: "Every can't-tell result", max: MAX_CANT_TELL_CHARS, whole: false }),
        ].filter(Boolean).join('\n\n').concat('\n');
    }

    function profilesOf(payload) {
        const labels = (payload.scans || []).flatMap((scan) => (Array.isArray(scan.profiles) && scan.profiles.length ? scan.profiles : [scan.profile]))
            .map((p) => (p && typeof p === 'object' ? p.label || p.id : p)).filter(Boolean);
        return [...new Set(labels)];
    }

    /** What the guide's files are read and filled with, for a report in `where`, a zip or a single file. */
    function prepare({ payload, title = '', sources, reportHtml = '', reportJson = '', where = 'zip' }) {
        const read = (name) => {
            if (typeof sources[name] !== 'string') throw new Error(`The report guide has no ${name}`);
            return guide.forReader(sources[name], 'kit', where);
        };
        const digest = reportDigest.buildReportDigest(payload.scans || [], { title, url: payload.url, date: payload.timestamp });
        const list = criteriaOf(digest);
        const profiles = profilesOf(payload);
        const fields = {
            title: title || payload.scenarioName || 'Accessibility report',
            address: payload.url || 'the site',
            date: String(payload.timestamp || '').slice(0, 10) || 'a date it does not record',
            checkedAgainst: profiles.join(', ') || 'a standard it does not name',
            scans: count(digest.totals.scans, 'scan'),
            failures: count(digest.totals.failures, 'failure'),
            cantTell: count(digest.totals.cantTell, 'result'),
            reportHtml, reportJson,
            reportVersion: String(payload.reportVersion ?? ''),
            criteriaList: criteriaList(list),
            criteriaSections: criteriaSections(list),
            rules: read('rules.md').trim(),
        };
        return { read, digest, page: (name) => fill(read(name), fields, name) };
    }

    /** The guide for people, as Markdown, for a single file: it carries no kit. */
    const buildHowToRead = (options) => prepare({ ...options, where: 'single' }).page('how-to-read.md');

    /**
     * The kit's files, by path in the package: { 'HOW-TO-READ.md': text, … }.
     * `sources` holds report-guide/'s files by name, as written;
     * `reportHtml` and `reportJson` are the report's own files in the package.
     */
    function buildReportKit(options) {
        const { read, digest, page } = prepare({ ...options, where: 'zip' });
        return {
            'HOW-TO-READ.md': page('how-to-read.md'),
            'AGENTS.md': page('agents.md'),
            'agent/SKILL.md': page('skill.md'),
            'agent/report.md': reportMd(digest),
            'agent/criteria.md': page('criteria.md'),
            'agent/explain-results.md': `${withoutHeader(read('explain-results.md'))}\n`,
            'agent/prioritise-fixes.md': `${withoutHeader(read('prioritise-fixes.md'))}\n`,
            'agent/next-steps.md': page('next-steps.md'),
            'agent/reading-the-json.md': page('reading-the-json.md'),
            'agent/report.schema.json': `${JSON.stringify(schemas.reportSchema(), null, 2)}\n`,
        };
    }

    return { SOURCES, buildHowToRead, buildReportKit, criteriaOf };
}));
