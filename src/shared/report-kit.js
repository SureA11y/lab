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
        module.exports = factory(require('./report-guide.js'), require('./report-digest.js'), require('./comparison-digest.js'), require('./digest-text.js'),
            require('./plain-language.js'), require('./wcag-criteria.js'), require('./report-schemas.js'));
    } else {
        root.A11Y_REPORT_KIT = factory(root.A11Y_REPORT_GUIDE, root.A11Y_REPORT_DIGEST, root.A11Y_COMPARISON_DIGEST, root.A11Y_DIGEST_TEXT,
            root.A11Y_PLAIN_LANGUAGE, root.A11Y_WCAG_CRITERIA, root.A11Y_REPORT_SCHEMAS);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (guide, reportDigest, comparisonDigest, digestText, plain, criteria, schemas) {

    /** The report-guide/ files the kit is written from. */
    const SOURCES = ['how-to-read.md', 'agents.md', 'skill.md', 'rules.md', 'criteria.md', 'explain-results.md', 'prioritise-fixes.md', 'next-steps.md', 'reading-the-json.md',
        'compare-how-to-read.md', 'compare-agents.md', 'compare-skill.md', 'comparison-rules.md',
        'batch-how-to-read.md', 'batch-agents.md', 'batch-skill.md'];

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

    const LINE_FORMAT = {
        report: 'Each line: occurrenceId | outcome | severity | rule | scan | element | what is wrong.',
        comparison: 'Each line: occurrenceId | what became of it | severity | rule | page | element | what is wrong.',
    };

    function findingsPart(digest, findings, { title, max, whole }) {
        if (!findings.length) return '';
        const all = whole ? digestText.findingTexts(digest, findings) : '';
        if (all && all.length <= max) return `## ${title}, whole\n\n${all}`;
        const lines = (some) => digestText.findingLines(digest, some);
        const shown = fitting(lines, findings, max);
        const rest = findings.length - shown.length;
        return [`## ${title}, a line each`, '', LINE_FORMAT[digestText.isComparison(digest) ? 'comparison' : 'report'], '', lines(shown),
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
    const tableOf = (files) => ['| File | What it is |', '|---|---|', ...files.map(([name, what]) => `| \`${name}\` | ${what} |`)].join('\n');
    const KIT_FILE = ['AGENTS.md`, `agent/', 'Everything an agent needs to read the report for you (see [Using it with other tools](#using-it-with-other-tools)).'];

    /** What an app zip holds: its report to read, this guide, its data and pictures, and the kit. */
    const appZipFiles = (reportHtml, reportJson) => [
        [reportHtml, 'The report, to read in any browser.'],
        ['HOW-TO-READ.html', 'This page.'],
        [reportJson, 'The report as data, for programs and for opening it again in surea11y scanner.'],
        ['images/', 'The pictures the report shows: pages, and the elements it found problems on.'],
    ];

    /**
     * `files`, what the package holds besides the kit, as [name, what it is]
     * for people; `inWords`, the same for an agent, in a phrase. Both default
     * to an app zip's.
     */
    function prepare({ payload, title = '', sources, reportHtml = '', reportJson = '', where = 'zip', files = null, inWords = null }) {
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
            filesTable: tableOf([...(files || appZipFiles(reportHtml, reportJson)), KIT_FILE]),
            filesInWords: inWords || `\`${reportHtml}\` to read, \`${reportJson}\` as data, and \`images/\``,
            dataFiles: `\`../${reportJson}\` is the whole report as JSON`,
            inWords: 'report.md',
            picturePath: TOP_PICTURES,
            reportVersion: String(payload.reportVersion ?? ''),
            criteriaList: criteriaList(list),
            criteriaSections: criteriaSections(list),
        };
        fields.rules = fill(read('rules.md').trim(), fields, 'rules.md');
        return { read, digest, page: (name) => fill(read(name), fields, name) };
    }

    /** The guide for people, as Markdown, for a single file: it carries no kit. */
    const buildHowToRead = (options) => prepare({ ...options, where: 'single' }).page('how-to-read.md');

    /**
     * The kit's files, by path in the package: { 'HOW-TO-READ.md': text, … }.
     * `sources` holds report-guide/'s files by name, as written;
     * `reportHtml` and `reportJson` are the report's own files in the package,
     * and `files` and `inWords` what else it holds, as prepare takes them.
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

    const CONTEXTS = {
        time: 'one site scanned over time, oldest first',
        versions: 'versions of one site, in the order chosen',
        variants: 'variants of one build, with no order between them',
    };
    const CONTEXT_HOW = {
        time: 'The reports are one site scanned over time, oldest first. Each failing element is followed from the first report to the last.',
        versions: 'The reports are versions of one site, in the order whoever compared them chose. Each failing element is followed from the first to the last.',
        variants: 'The reports are variants of one build, with no order between them: none is later or better. For each failing element, the comparison says which variants it fails in.',
    };
    const CHANGE_WORDS = {
        new: 'it fails in the last report, and did not in the reports before it that scanned its page.',
        'on a new page': 'it fails on a page only the later reports scanned.',
        'came back': 'it failed, stopped failing, and fails again in the last report.',
        'still failing': 'it fails in the first report, and in every later report that scanned its page.',
        fixed: 'it failed before, and the last report scanned its page and found it no longer fails.',
        'to review': 'it failed before, and in the last report a person has to decide.',
        'not scanned': 'it failed before, and the last report did not scan its page: nothing is known.',
        'in all': 'it fails in every variant.',
        'in some': 'it fails in some of the variants.',
        'in one': 'it fails in one variant only.',
    };
    const ORDERED_CHANGES = ['new', 'on a new page', 'came back', 'still failing', 'fixed', 'to review', 'not scanned'];
    const VARIANT_CHANGES = ['in all', 'in some', 'in one'];

    function changeWords(digest) {
        const counts = new Map();
        for (const f of digest.findings) counts.set(f.change, (counts.get(f.change) || 0) + 1);
        return (digest.context === 'variants' ? VARIANT_CHANGES : ORDERED_CHANGES)
            .map((change) => `- **${change[0].toUpperCase()}${change.slice(1)}**: ${CHANGE_WORDS[change]} Here: ${counts.get(change) || 0}.`).join('\n');
    }

    function comparisonMd(digest) {
        const toAct = (f) => f.states.at(-1) === 'fail' || digest.context === 'variants';
        return [
            '# The comparison in words', '', digestText.outlineOf(digest), '',
            findingsPart(digest, digest.findings.filter(toAct), { title: 'Every element still to fix', max: MAX_FAILURES_CHARS, whole: true }),
            findingsPart(digest, digest.findings.filter((f) => !toAct(f)), { title: 'Every element that no longer fails', max: MAX_CANT_TELL_CHARS, whole: false }),
        ].filter(Boolean).join('\n\n').concat('\n');
    }

    /**
     * A comparison's kit, by path in its zip, as buildReportKit's: `result`
     * is the comparison as the app shows it (diffReports, diffReportSeries),
     * `context` what the reports are, `reports` their JSON, `comparisonHtml`
     * the comparison's own file in the zip, if it has one; `files`, what the
     * zip holds besides the kit, as prepare takes them.
     */
    const comparisonFiles = (comparisonHtml) => [
        ...(comparisonHtml ? [[comparisonHtml, 'The comparison, to read in any browser.']] : []),
        ['HOW-TO-READ.html', 'This page.'],
        ['comparison.json', 'How the reports go together: their order and what they are.'],
        ['reports/', 'Each report as data, for programs and for opening the comparison again in surea11y scanner.'],
        ['images/', 'The pictures the reports show.'],
    ];

    function buildComparisonKit({ result, context = 'time', reports = [], title = '', sources, comparisonHtml = '', files = null }) {
        const read = (name) => {
            if (typeof sources[name] !== 'string') throw new Error(`The report guide has no ${name}`);
            return guide.forReader(sources[name], 'kit', ['zip', context === 'variants' ? 'variants' : 'ordered']);
        };
        const digest = comparisonDigest.buildComparisonDigest(result, { context });
        const versions = [...new Set(reports.map((r) => r?.reportVersion).filter((v) => v !== undefined))];
        const fields = {
            title: title || digest.title || 'Accessibility comparison',
            reportCount: String(digest.columns.length),
            contextWords: CONTEXTS[digest.context] || digest.context,
            contextHow: CONTEXT_HOW[digest.context] || '',
            headline: String(digest.lead || '').trim(),
            columns: digest.columns.map((c, i) => `${i + 1}. **${c.label}**, ${c.date ? String(c.date).slice(0, 10) : 'no date'}: ${count(c.scans, 'scan')}, ${count(c.failures, 'failure')} on ${count(c.elements, 'element')}.`).join('\n'),
            changeWords: changeWords(digest),
            filesTable: tableOf([...(files || comparisonFiles(comparisonHtml)), ['AGENTS.md`, `agent/', 'Everything an agent needs to read the comparison for you.']]),
            filesInWords: `${comparisonHtml ? `\`${comparisonHtml}\` to read, ` : ''}\`comparison.json\` and \`reports/\` as data, and \`images/\``,
            dataFiles: 'Each file in `../reports/` is one of the compared reports as JSON',
            inWords: 'comparison.md',
            picturePath: TOP_PICTURES,
            reportVersion: versions.join(' or ') || 'unknown',
            comparisonRules: read('comparison-rules.md').trim(),
        };
        fields.rules = fill(read('rules.md').trim(), fields, 'rules.md');
        const page = (name) => fill(read(name), fields, name);
        return {
            'HOW-TO-READ.md': page('compare-how-to-read.md'),
            'AGENTS.md': page('compare-agents.md'),
            'agent/SKILL.md': page('compare-skill.md'),
            'agent/comparison.md': comparisonMd(digest),
            'agent/explain-results.md': `${withoutHeader(read('explain-results.md'))}\n`,
            'agent/prioritise-fixes.md': `${withoutHeader(read('prioritise-fixes.md'))}\n`,
            'agent/next-steps.md': page('next-steps.md'),
            'agent/reading-the-json.md': page('reading-the-json.md'),
            'agent/report.schema.json': `${JSON.stringify(schemas.reportSchema(), null, 2)}\n`,
            'agent/comparison.schema.json': `${JSON.stringify(schemas.comparisonSchema(), null, 2)}\n`,
        };
    }

    /** What a batch's kit keeps of one run's result, so that a batch's results are read one at a time. */
    function runSummary(payload, { title = '' } = {}) {
        const digest = reportDigest.buildReportDigest(payload.scans || [], { title, url: payload.url, date: payload.timestamp });
        return { outline: digestText.outlineOf(digest), rules: digest.rules, totals: digest.totals, profiles: profilesOf(payload), reportVersion: payload.reportVersion ?? null };
    }

    const RUN_STATUS = { done: 'completed', failed: 'completed, with failures that fail the run', error: 'did not complete', cancelled: 'cancelled', interrupted: 'interrupted', waiting: 'not run', running: 'still running' };
    const statusOf = (run) => RUN_STATUS[run.status] || String(run.status || 'unknown');
    const cell = (text) => String(text ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ');

    // batch.md stays readable in one go: past this, a run gets its line, not its outline.
    const MAX_BATCH_CHARS = 300_000;

    function batchMd(runs, title) {
        let size = 0;
        const parts = [`# The batch in words\n\nBatch: ${title}\nRuns: ${runs.length}`];
        runs.forEach((run, i) => {
            const head = [`## Run ${i + 1}: ${run.name || 'unnamed'}`, '', `Status: ${statusOf(run)}`, `Address: ${run.url || 'not recorded'}`, `File: ${run.file ? `../${run.file}` : 'none'}`];
            let body = run.summary ? run.summary.outline : run.why || 'No result.';
            if (run.summary && size + body.length > MAX_BATCH_CHARS) body = 'Its outline is left out here, for length: read its file.';
            size += body.length;
            parts.push([...head, '', body].join('\n'));
        });
        return `${parts.join('\n\n')}\n`;
    }

    /** The sections of how-to-read.md that hold for any report, for a batch's guide. */
    const TOP_PICTURES = 'a path from the top of this folder (`images/…`)';
    const PICTURES = {
        shared: [', and `images/` holds their pictures', '\n| `../images/` | Pictures of the pages and of the elements found, shared by the results. |'],
        perRun: [', and each run\'s folder holds its pictures in `images/`', '\n| `../<run>/images/` | Each run\'s pictures of its pages and of the elements found. |'],
        none: ['', ''],
    };
    const REPORT_SECTIONS = ['How to read it', 'What it does not say', 'What fails here, in plain words', 'What to do next', 'Words'];
    const sectionsOf = (text, titles) => text.split(/^(?=## )/m).filter((part) => titles.some((t) => part.startsWith(`## ${t}\n`))).join('').trim();

    /**
     * A batch's kit, by path in its zip, as buildReportKit's: `runs` are
     * [{ name, url, status, file, summary, why }], `summary` as runSummary
     * gives it, or null with `why` there is none; `files` what else the zip
     * holds, as prepare takes them; `pictures` where the results' pictures are:
     * 'shared' in one images/, 'perRun' in each run's folder, or 'none'.
     */
    function buildBatchKit({ title = '', date = '', runs = [], sources, files = [], pictures = 'shared' }) {
        const read = (name) => {
            if (typeof sources[name] !== 'string') throw new Error(`The report guide has no ${name}`);
            return guide.forReader(sources[name], 'kit', 'zip');
        };
        const done = runs.filter((run) => run.summary);
        const total = (key) => done.reduce((n, run) => n + (run.summary.totals[key] || 0), 0);
        const unique = (values) => [...new Set(values.filter((v) => v !== null && v !== undefined && v !== ''))];
        const list = criteriaOf({ rules: done.flatMap((run) => run.summary.rules) });
        const missing = runs.length - done.length;
        const fields = {
            title: title || 'Accessibility batch',
            date: String(date || '').slice(0, 10) || 'a date it does not record',
            runCount: count(runs.length, 'run'),
            inShort: `${done.length} of ${count(runs.length, 'run')} ${done.length === 1 ? 'has' : 'have'} a result, with ${count(total('scans'), 'scan')} in all: ${count(total('failures'), 'failure')}, and ${count(total('cantTell'), 'result')} that a person has to decide.${missing ? ` ${count(missing, 'run')} did not complete, and found nothing only because ${missing === 1 ? 'it' : 'they'} did not run.` : ''}`,
            checkedAgainst: unique(done.flatMap((run) => run.summary.profiles)).join(', ') || 'a standard they do not name',
            runsTable: ['| Run | Address | Status | Scans | Failures | Can\'t tell | File |', '|---|---|---|---|---|---|---|',
                ...runs.map((run) => `| ${cell(run.name || 'unnamed')} | ${cell(run.url)} | ${cell(statusOf(run))} | ${run.summary ? run.summary.totals.scans : ''} | ${run.summary ? run.summary.totals.failures : ''} | ${run.summary ? run.summary.totals.cantTell : ''} | ${run.file ? `\`${cell(run.file)}\`` : ''} |`)].join('\n'),
            filesTable: tableOf([...files, ['AGENTS.md`, `agent/', 'Everything an agent needs to read the batch for you (see [Using it with other tools](#using-it-with-other-tools)).']]),
            criteriaList: criteriaList(list),
            criteriaSections: criteriaSections(list),
            dataFiles: 'Each run\'s result, named by `items[].file` in `../batch.json`, is a report as JSON',
            inWords: 'batch.md',
            picturesInWords: PICTURES[pictures][0],
            picturesRow: PICTURES[pictures][1],
            picturePath: pictures === 'perRun' ? 'a path from its run\'s folder (`images/…`, so `<run>/images/…` from the top of the batch)' : TOP_PICTURES,
            reportVersion: unique(done.map((run) => run.summary.reportVersion)).join(' or ') || 'unknown',
        };
        fields.rules = fill(read('rules.md').trim(), fields, 'rules.md');
        const page = (name) => fill(read(name), fields, name);
        return {
            'HOW-TO-READ.md': fill(read('batch-how-to-read.md'), { ...fields, reportSections: fill(sectionsOf(read('how-to-read.md'), REPORT_SECTIONS), fields, 'how-to-read.md') }, 'batch-how-to-read.md'),
            'AGENTS.md': page('batch-agents.md'),
            'agent/SKILL.md': page('batch-skill.md'),
            'agent/batch.md': batchMd(runs, fields.title),
            'agent/criteria.md': page('criteria.md'),
            'agent/explain-results.md': `${withoutHeader(read('explain-results.md'))}\n`,
            'agent/prioritise-fixes.md': `${withoutHeader(read('prioritise-fixes.md'))}\n`,
            'agent/next-steps.md': page('next-steps.md'),
            'agent/reading-the-json.md': page('reading-the-json.md'),
            'agent/report.schema.json': `${JSON.stringify(schemas.reportSchema(), null, 2)}\n`,
        };
    }

    return { SOURCES, buildBatchKit, buildComparisonKit, buildHowToRead, buildReportKit, criteriaOf, runSummary };
}));
