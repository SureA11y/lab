'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { GUIDE_FOLDER } = require('./report-guide');
const { SOURCES, buildBatchKit, buildComparisonKit, buildHowToRead, buildReportKit, criteriaOf } = require('./report-kit');
const { diffReports } = require('./report-diff');
const { diffReportSeries } = require('./report-multi-diff');
const { comparisonSchema } = require('./report-schemas');
const { buildReportDigest } = require('./report-digest');
const { reportSchema } = require('./report-schemas');
const { libraryTools, procedureTool, reportTools } = require('../server-side/agent/report-tools');
const { readLabLibrary } = require('../server-side/agent/library');

const FIXTURES = path.join(__dirname, '..', 'js', 'fixtures');
const SAMPLES = fs.readdirSync(FIXTURES).filter((f) => f.endsWith('.report.json')).map((f) => JSON.parse(fs.readFileSync(path.join(FIXTURES, f), 'utf8')));
const WCAG = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'standards-wcag.report.json'), 'utf8'));
const sources = Object.fromEntries(SOURCES.map((name) => [name, fs.readFileSync(path.join(GUIDE_FOLDER, name), 'utf8')]));
const kitOf = (payload, more = {}) => buildReportKit({ payload, title: 'Shop', sources, reportHtml: 'Shop.html', reportJson: 'Shop.a11y-report.json', ...more });

const occurrence = (id) => ({ occurrenceId: id, pageUrl: 'https://shop.example/', target: [`#${id}`], html: `<img id="${id}">`, failureSummary: 'The image has no text alternative.' });
const scanOf = (id, findings) => ({ id, label: id, url: 'https://shop.example/', profile: { id: 'wcag22-aa', label: 'WCAG 2.2 AA' }, wcag: { version: '2.2', level: 'AA' }, canonical: { findings } });
const finding = (ruleId, outcome, occurrences, sc = '1.1.1') => ({ id: ruleId, ruleId, title: ruleId, outcome, severity: 'serious', wcag: { sc: [sc] }, standards: { normativeMappings: [{ standard: 'WCAG', requirement: sc, level: 'A' }] }, occurrences });

test('the kit has its files, every field filled and no mark left', () => {
    const files = kitOf(WCAG);
    assert.deepEqual(Object.keys(files).sort(), ['AGENTS.md', 'HOW-TO-READ.md', 'agent/SKILL.md', 'agent/criteria.md', 'agent/explain-results.md', 'agent/next-steps.md',
        'agent/prioritise-fixes.md', 'agent/reading-the-json.md', 'agent/report.md', 'agent/report.schema.json']);
    for (const [name, text] of Object.entries(files)) {
        assert.doesNotMatch(text, /\{\{\w+\}\}|<\/?(chat|kit)>/, name);
        assert.ok(text.endsWith('\n'), name);
    }
    assert.match(files['HOW-TO-READ.md'], /^\*\*Shop\*\*, scanned on \d{4}-\d\d-\d\d, checked against WCAG 2\.2 AA\./m);
    assert.match(files['HOW-TO-READ.md'], /It found\n3 failures, and 5 results that a person has to decide/);
    assert.match(files['AGENTS.md'], /`Shop\.html` to read, `Shop\.a11y-report\.json` as data/);
    assert.match(files['agent/SKILL.md'], /^---\nname: read-accessibility-report\ndescription: .+\n---\n/);
    assert.match(files['agent/SKILL.md'], /"Can't tell" results are questions for a person/);
    assert.doesNotMatch(files['agent/explain-results.md'], /^---/);
    assert.deepEqual(JSON.parse(files['agent/report.schema.json']), reportSchema());
});

test('the kit names none of the chat\'s tools', () => {
    const digest = { version: 1, kind: 'report', totals: {}, scans: [], rules: [], findings: [], texts: [] };
    const tools = [...reportTools(digest, readLabLibrary()), procedureTool(), ...libraryTools(readLabLibrary())].map((tool) => tool.name);
    for (const [name, text] of Object.entries(kitOf(WCAG))) {
        if (name.endsWith('.json')) continue;
        for (const tool of [...tools, 'leftOut']) assert.ok(!text.includes(tool), `${name} names ${tool}`);
    }
});

test('the criteria go most failures first, in plain words, with their Understanding page', () => {
    const payload = { reportVersion: 4, url: 'https://shop.example/', timestamp: '2026-01-02T10:00:00Z', scans: [scanOf('s1', [
        finding('alt', 'fail', [occurrence('occ_00000000000001')]),
        finding('contrast', 'fail', [occurrence('occ_00000000000002'), occurrence('occ_00000000000003')], '1.4.3'),
        finding('focus', 'cantTell', [occurrence('occ_00000000000004')], '2.4.7'),
    ])] };
    const list = criteriaOf(buildReportDigest(payload.scans));
    assert.deepEqual(list.map((e) => [e.sc, e.fail, e.cantTell]), [['1.4.3', 2, 0], ['1.1.1', 1, 0], ['2.4.7', 0, 1]]);
    const files = kitOf(payload);
    assert.match(files['HOW-TO-READ.md'], /- \*\*Text too faint to read\*\* \(WCAG 1\.4\.3, Contrast \(Minimum\), level AA\)\. .+ Here: 2 failures\./);
    assert.match(files['agent/criteria.md'], /## WCAG 1\.4\.3 Contrast \(Minimum\) \(AA\)\n\n- What fails: Text too faint to read\.[\s\S]+Understanding page: https:\/\/www\.w3\.org\/WAI\/WCAG22\/Understanding\/contrast-minimum\.html/);
    const none = kitOf({ ...payload, scans: [scanOf('s1', [])] });
    assert.match(none['HOW-TO-READ.md'], /The scans found no failures, and nothing for a person to decide\. That does not mean the site is accessible/);
});

test('the criteria are found as the app keeps a finding, and from EN 301 549\'s web clauses', () => {
    const slim = { url: 'https://shop.example/', scans: [scanOf('s1', [{ ruleId: 'alt', title: 'alt', outcome: 'fail', severity: 'serious', wcag: { sc: ['1.1.1'] }, occurrences: [occurrence('occ_00000000000001')] }])] };
    assert.deepEqual(criteriaOf(buildReportDigest(slim.scans)).map((e) => e.sc), ['1.1.1']);
    const en = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'standards-en301549.report.json'), 'utf8'));
    const list = criteriaOf(buildReportDigest(en.scans));
    assert.ok(list.length && list.every((e) => e.sc), list.map((e) => e.sc).join());
});

test('report.md gives failures whole when they fit, a line each when not, and leaves the rest to the JSON', () => {
    const few = kitOf(WCAG)['agent/report.md'];
    assert.match(few, /## Every failure, whole/);
    const many = Array.from({ length: 3000 }, (_, i) => occurrence(`occ_${String(i).padStart(14, '0')}`));
    const big = kitOf({ url: 'https://shop.example/', scans: [scanOf('s1', [finding('alt', 'fail', many)])] })['agent/report.md'];
    assert.match(big, /## Every failure, a line each\n\nEach line: occurrenceId \| outcome/);
    assert.match(big, /\n\d+ more not listed here: they are in the JSON \(reading-the-json\.md\)\.\n$/);
    assert.ok(big.length < 230_000);
});

/** The schema's node at a path ("scans[].canonical.findings[]"), or null where the schema does not describe it. */
function schemaAt(schema, dotted) {
    const deref = (node) => {
        for (;;) {
            if (node?.$ref) node = schema.$defs[node.$ref.replace('#/$defs/', '')];
            else if (node?.anyOf?.some((o) => o.properties || o.items || o.$ref)) node = node.anyOf.find((o) => o.properties || o.items || o.$ref);
            else return node;
        }
    };
    let node = schema;
    for (const part of dotted.split('.')) {
        const [, name, list] = /^(\w+)((?:\[\])?)$/.exec(part);
        node = deref(node)?.properties?.[name];
        if (!node) return null;
        if (list) node = deref(node).items;
    }
    return node;
}

/** Whether a sample report has a value at the path. */
function sampleHas(dotted) {
    const step = (values, part) => {
        const [, name, list] = /^(\w+)((?:\[\])?)$/.exec(part);
        const next = values.map((v) => v?.[name]).filter((v) => v !== undefined && v !== null);
        return list ? next.flatMap((v) => (Array.isArray(v) ? v : [])) : next;
    };
    return dotted.split('.').reduce(step, SAMPLES).length > 0;
}

test('every path the JSON guide names is in the schema or in a report', () => {
    const schema = reportSchema();
    const paths = [...sources['reading-the-json.md'].matchAll(/^\| `([\w.[\]]+)` \|/gm)].map((m) => m[1]);
    assert.ok(paths.length >= 30);
    for (const dotted of paths) assert.ok(schemaAt(schema, dotted) || sampleHas(dotted), dotted);
    assert.ok(!schemaAt(schema, 'scans[].canonical.findings[].occurrences[].nothing') && !sampleHas('scans[].nothing'));
});

test('the outcomes and severities the JSON guide lists are the schema\'s', () => {
    const { finding: f } = reportSchema().$defs;
    const text = sources['reading-the-json.md'];
    for (const outcome of f.properties.outcome.enum) assert.match(text, new RegExp(`\`${outcome}\``), outcome);
    for (const severity of f.properties.severity.anyOf[0].enum) assert.match(text, new RegExp(`\`${severity}\``), severity);
});

const dayReport = (day, pages) => ({
    reportVersion: 4, url: 'https://shop.example/', runId: `run-${day}`, timestamp: `2026-01-0${day}T10:00:00.000Z`, scenarioName: 'Shop',
    scans: Object.entries(pages).map(([page, findings]) => ({ id: page, url: `https://shop.example${page}`, canonical: { findings } })),
});
const failing = (ruleId, targets) => ({ ruleId, title: ruleId, outcome: 'fail', severity: 'serious', occurrences: targets.map((t) => ({ target: [t], html: `<i id="${t}">`, failureSummary: `${t} fails` })) });

test('a comparison\'s kit says what became of each element, in the words of its kind of comparison', () => {
    const reports = [dayReport(1, { '/': [failing('name', ['a', 'b'])] }), dayReport(2, { '/': [failing('name', ['b', 'c'])] })];
    const files = buildComparisonKit({ result: diffReports(...reports), context: 'time', reports, title: 'Shop over time', sources, comparisonHtml: 'Shop.html' });
    assert.deepEqual(Object.keys(files).sort(), ['AGENTS.md', 'HOW-TO-READ.md', 'agent/SKILL.md', 'agent/comparison.md', 'agent/comparison.schema.json', 'agent/explain-results.md',
        'agent/next-steps.md', 'agent/prioritise-fixes.md', 'agent/reading-the-json.md', 'agent/report.schema.json']);
    for (const [name, text] of Object.entries(files)) assert.doesNotMatch(text, /\{\{\w+\}\}|<\/?(chat|kit|zip|single)>/, name);
    const guide = files['HOW-TO-READ.md'];
    assert.match(guide, /^\*\*Shop over time\*\*: 2 accessibility reports compared, one site scanned over time, oldest first\./m);
    assert.match(guide, /- \*\*New\*\*: .+ Here: 1\./);
    assert.match(guide, /- \*\*Fixed\*\*: .+ Here: 1\./);
    assert.match(guide, /- \*\*Still failing\*\*: .+ Here: 1\./);
    assert.doesNotMatch(guide, /In all/);
    assert.match(files['agent/SKILL.md'], /The comparison counts a rule as new/);
    assert.match(files['agent/SKILL.md'], /the report in words \(comparison\.md\)/);
    assert.doesNotMatch(files['agent/SKILL.md'], /report\.md|\{\{/);
    assert.match(files['agent/reading-the-json.md'], /Each file in `\.\.\/reports\/` is one of the compared reports as JSON, in format\s+version 4\./);
    assert.match(files['agent/comparison.md'], /^# The comparison in words\n\nComparison: /);
    assert.deepEqual(JSON.parse(files['agent/comparison.schema.json']), comparisonSchema());

    const variants = buildComparisonKit({ result: diffReportSeries(reports), context: 'variants', reports, sources, comparisonHtml: 'Shop.html' });
    assert.match(variants['HOW-TO-READ.md'], /- \*\*In all\*\*: .+ Here: 1\.\n- \*\*In some\*\*: .+\n- \*\*In one\*\*: .+ Here: 2\./);
    assert.doesNotMatch(variants['HOW-TO-READ.md'], /\*\*Fixed\*\*/);
});

test('the guide for a single file names none of the zip\'s files', () => {
    const single = buildHowToRead({ payload: WCAG, title: 'Shop', sources });
    assert.doesNotMatch(single, /AGENTS\.md|agent\/|a11y-report\.json/);
    assert.match(single, /The report's zip\nholds the same report/);
});

test('a batch kit says where its pictures are', () => {
    const skillOf = (pictures) => buildBatchKit({ title: 'Shop', runs: [], sources, pictures })['agent/SKILL.md'];
    const agentsOf = (pictures) => buildBatchKit({ title: 'Shop', runs: [], sources, pictures })['AGENTS.md'];
    assert.match(skillOf('shared'), /\| `\.\.\/images\/` \|/);
    assert.match(skillOf('perRun'), /\| `\.\.\/<run>\/images\/` \| Each run's pictures/);
    assert.doesNotMatch(skillOf('perRun'), /`\.\.\/images\/`/);
    assert.match(agentsOf('perRun'), /each run's folder holds its pictures in `images\/`/);
    assert.doesNotMatch(skillOf('none') + agentsOf('none'), /images\//);
    const json = (pictures) => buildBatchKit({ title: 'Shop', runs: [], sources, pictures })['agent/reading-the-json.md'];
    assert.match(json('perRun'), /a path from its run's folder \(`images\/…`, so `<run>\/images\/…` from the top of the batch\)/);
    assert.match(json('shared'), /a path from the top of this folder \(`images\/…`\)/);
});
