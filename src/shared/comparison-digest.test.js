'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildComparisonDigest, changeOf } = require('./comparison-digest');
const { diffReports } = require('./report-diff');
const { diffReportSeries } = require('./report-multi-diff');

const finding = (ruleId, targets, outcome = 'fail') => ({
    ruleId, title: ruleId, outcome, severity: 'serious',
    occurrences: targets.map((target) => ({ target: [target], html: `<i id="${target}">`, failureSummary: `${target} fails` })),
});
const report = (day, pages) => ({
    url: 'https://example.com/', runId: `run-${day}`, timestamp: `2026-01-0${day}T10:00:00.000Z`, scenarioName: 'Shop',
    scans: Object.entries(pages).map(([path, findings]) => ({ id: path, url: `https://example.com${path}`, canonical: { findings } })),
});
const changes = (digest) => Object.fromEntries(digest.findings.map((f) => [`${f.page} ${f.target}`, f.change]));

test('what became of an element, from its state in each report', () => {
    const cases = [
        ['fail clear', 'fixed'], ['fail review', 'to review'], ['fail unscanned', 'not scanned'],
        ['clear fail', 'new'], ['unscanned fail', 'on a new page'], ['fail fail', 'still failing'],
        ['fail clear fail', 'came back'], ['clear fail fail', 'new'], ['clear fail clear fail', 'came back'],
        ['fail unscanned fail', 'still failing'], ['clear fail clear', 'fixed'],
    ];
    for (const [states, change] of cases) assert.equal(changeOf(states.split(' '), true), change, states);
    assert.deepEqual(['fail fail', 'fail clear clear', 'fail clear fail'].map((s) => changeOf(s.split(' '), false)), ['in all', 'in one', 'in some']);
});

test('a new element of a rule that already failed is new, though the rule is not', () => {
    const digest = buildComparisonDigest(diffReports(
        report(1, { '/': [finding('name', ['a', 'b'])], '/old': [finding('name', ['d'])] }),
        report(2, { '/': [finding('name', ['b', 'c']), finding('alt', ['e'], 'cantTell')] }),
    ));
    assert.deepEqual(changes(digest), { '/ a': 'fixed', '/ b': 'still failing', '/ c': 'new', '/old d': 'not scanned' });
    assert.deepEqual(digest.rules.map((r) => [r.id, r.category, r.counts]), [['name', 'persistent', [3, 2]]]);
    assert.deepEqual(digest.columns.map((c) => [c.label, c.scans, c.failures]), [['Baseline: Shop', 2, 3], ['Latest: Shop', 1, 2]]);
    assert.ok(digest.cautions.some((c) => /same number of pages \(2, 1\)/.test(c)));
    assert.deepEqual(digest.pages, [{ page: '/', counts: [2, 2] }, { page: '/old', counts: [1, null] }]);
});

test('an element is told as the last report where it fails has it', () => {
    const later = report(2, { '/': [finding('name', ['a'])] });
    later.scans[0].canonical.findings[0].occurrences[0].html = '<i class="later">';
    const digest = buildComparisonDigest(diffReports(report(1, { '/': [finding('name', ['a'])] }), later));
    assert.equal(digest.texts[digest.findings[0].html], '<i class="later">');
});

test('its elements have the ids the comparison on screen gives them', () => {
    const result = diffReports(report(1, { '/': [finding('name', ['a', 'b'])] }), report(2, { '/': [finding('name', ['b', 'c'])] }));
    const shown = result.rows.flatMap((r) => r.occ.map((o) => o.occurrenceId)).sort();
    assert.deepEqual(buildComparisonDigest(result).findings.map((f) => f.id).sort(), shown);
});

test('pages under another folder are matched when the comparison leaves the folder out', () => {
    const pair = [report(1, { '/v1/x': [finding('name', ['a'])] }), report(2, { '/v2/x': [finding('name', ['a'])] })];
    assert.deepEqual(Object.values(changes(buildComparisonDigest(diffReports(...pair)))).sort(), ['not scanned', 'on a new page']);
    assert.deepEqual(changes(buildComparisonDigest(diffReports(...pair, { pathPrefixes: ['/v1', '/v2'] }))), { '/x a': 'still failing' });
});

test('three reports or more, in order or as variants', () => {
    const reports = [report(1, { '/': [finding('name', ['a', 'b'])] }), report(2, { '/': [finding('name', ['b'])] }), report(3, { '/': [finding('name', ['a', 'b'])] })];
    const series = buildComparisonDigest(diffReportSeries(reports));
    assert.deepEqual(changes(series), { '/ a': 'came back', '/ b': 'still failing' });
    assert.equal(series.columns.length, 3);
    const variants = buildComparisonDigest(diffReportSeries(reports, { mode: 'matrix' }), { context: 'variants' });
    assert.deepEqual(changes(variants), { '/ a': 'in some', '/ b': 'in all' });
});
