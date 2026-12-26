'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildReportDigest } = require('./report-digest');

const occurrence = (id, extra = {}) => ({ occurrenceId: id, target: ['main > img'], html: '<img>', failureSummary: 'No alt', hint: 'Add alt', ...extra });
const finding = (extra = {}) => ({
    ruleId: 'wcag-1.1.1', title: 'Images', outcome: 'fail', severity: 'serious',
    standards: { normativeMappings: [{ standard: 'WCAG', requirement: '1.1.1', level: 'A' }] }, occurrences: [], ...extra,
});
const scan = (id, findings, extra = {}) => ({ id, label: id, url: `https://example.com/${id}`, profile: { id: 'wcag22-aa', label: 'WCAG 2.2 AA' }, canonical: { findings }, ...extra });

test('it keeps the failures and the questions, and leaves out what passed', () => {
    const digest = buildReportDigest([scan('home', [
        finding({ occurrences: [occurrence('occ_a'), occurrence('occ_b', { occurrenceOutcome: 'cantTell', lean: { toward: 'fail' } })] }),
        finding({ ruleId: 'wcag-2.4.2', outcome: 'pass', occurrences: [occurrence('occ_c')] }),
    ])], { title: 'Shop' });
    assert.deepEqual(digest.totals, { scans: 1, failures: 1, cantTell: 1 });
    assert.deepEqual(digest.findings.map((f) => [f.id, f.outcome, f.lean]), [['occ_a', 'fail', undefined], ['occ_b', 'cantTell', 'fail']]);
    assert.deepEqual(digest.scans[0].profiles, ['WCAG 2.2 AA']);
    assert.deepEqual(digest.rules[0].standards, ['WCAG 1.1.1 (A)']);
});

test('a text that repeats is kept once', () => {
    const digest = buildReportDigest([scan('a', [finding({ occurrences: [occurrence('occ_a')] })]), scan('b', [finding({ occurrences: [occurrence('occ_b')] })])]);
    assert.deepEqual(digest.texts, ['<img>', 'No alt', 'Add alt']);
    assert.equal(digest.findings[0].what, digest.findings[1].what);
});

test('every finding has an id of its own, with or without one in the report', () => {
    const digest = buildReportDigest([scan('a', [finding({ occurrences: [occurrence('occ_a'), occurrence('occ_a'), occurrence(undefined)] })])]);
    const ids = digest.findings.map((f) => f.id);
    assert.equal(new Set(ids).size, 3);
    assert.deepEqual(ids.slice(0, 2), ['occ_a', 'occ_a-2']);
});

test('what the engine counted and did not list is in the totals', () => {
    const digest = buildReportDigest([scan('a', [finding({ unlisted: 40, occurrences: [occurrence('occ_a')] })])]);
    assert.equal(digest.totals.failures, 41);
    assert.equal(digest.findings.length, 1);
});

test('a rule takes its worst severity, and failures come before questions', () => {
    const digest = buildReportDigest([scan('a', [
        finding({ ruleId: 'q', outcome: 'cantTell', severity: 'critical', occurrences: [occurrence('occ_q')] }),
        finding({ occurrences: [occurrence('occ_a', { severity: 'minor' }), occurrence('occ_b', { severity: 'critical' })] }),
    ])]);
    assert.deepEqual(digest.rules.map((r) => [r.id, r.severity]), [['wcag-1.1.1', 'critical'], ['q', 'critical']]);
});

test('how failures spread is said from ten scans on', () => {
    const scans = (n) => Array.from({ length: n }, (_, i) => scan(`s${i}`, [finding({ occurrences: [occurrence(`occ_${i}`)] })]));
    assert.equal(buildReportDigest(scans(9)).pattern, undefined);
    const digest = buildReportDigest(scans(10));
    assert.equal(digest.pattern, 'widespread');
    assert.equal(digest.rules[0].spread, 'component');
});

test('a report with nothing in it has an empty digest', () => {
    assert.deepEqual(buildReportDigest([]).totals, { scans: 0, failures: 0, cantTell: 0 });
    assert.deepEqual(buildReportDigest(null).findings, []);
});

test('a rule\'s standards come from its mappings, or from the fields the app keeps them in', () => {
    const scan = (finding) => ({ id: 's1', url: 'https://a.example/', canonical: { findings: [{ ruleId: 'r', outcome: 'fail', occurrences: [{ target: ['img'] }], ...finding }] } });
    const standardsOf = (finding) => buildReportDigest([scan(finding)]).rules[0].standards;
    assert.deepEqual(standardsOf({ wcag: { sc: ['1.1.1'] }, standards: { normativeMappings: [{ standard: 'WCAG', requirement: '1.1.1', level: 'A' }] } }), ['WCAG 1.1.1 (A)']);
    assert.deepEqual(standardsOf({ wcag: { sc: ['1.4.3'] } }), ['WCAG 1.4.3 (AA)']);
    assert.deepEqual(standardsOf({ wcag: { sc: [] }, en301549: [{ clause: '9.1.1.1', wcagSc: ['1.1.1'] }], standards: { normativeMappings: [{ standard: 'RGAA', requirement: '1.1' }] } }), ['EN 301 549 9.1.1.1', 'RGAA 1.1']);
});
