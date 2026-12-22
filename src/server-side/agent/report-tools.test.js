'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildComparisonDigest } = require('../../shared/comparison-digest');
const { diffReports } = require('../../shared/report-diff');
const { buildReportDigest } = require('../../shared/report-digest');
const { carried, instructionsFor } = require('./chat');
const { checkDigest, compactHtml, outlineOf, reportText } = require('../../shared/digest-text');
const { reportTools } = require('./report-tools');
const { callTool } = require('./tool-server');

const occurrence = (id, extra = {}) => ({ occurrenceId: id, target: [`#${id}`], html: `<a id="${id}">`, failureSummary: 'No name', hint: 'Name it', severityBasis: { why: 'Nobody hears it' }, ...extra });
const scanOf = (id, outcome, occurrences) => ({ id, label: `Page ${id}`, url: `https://example.com/${id}`, canonical: { findings: [{ ruleId: 'wcag-4.1.2-name', title: 'Name', outcome, severity: 'critical', occurrences }] } });
const digest = buildReportDigest([
    scanOf('s1', 'fail', Array.from({ length: 45 }, (_, i) => occurrence(`occ_${i}`))),
    scanOf('s2', 'cantTell', [occurrence('occ_q', { howToCheck: { steps: ['Tab to it'], passWhen: 'It is named', failWhen: 'It is not' } })]),
], { title: 'Shop', url: 'https://example.com/' });
const none = { skills: [], references: [] };
const run = (name, input, library = none, options) => callTool(reportTools(digest, library, options).find((t) => t.name === name), input);

test('the outline has the totals on screen, the scans and the rules', () => {
    const outline = outlineOf(digest);
    assert.match(outline, /2 scans, 45 failures, 1 can't-tell result/);
    assert.match(outline, /Scans, each address after https:\/\/example\.com\/:\n- s1: Page s1, s1: 45 failures, 0 can't tell/);
    assert.match(outline, /- wcag-4\.1\.2-name \(critical\): Name\. 45 in 1 scan/);
});

test('the outline of a long report lists the scans with most failures and says how many it leaves out', () => {
    const long = buildReportDigest(Array.from({ length: 80 }, (_, i) => scanOf(`s${i}`, 'fail', i === 79 ? [occurrence('a'), occurrence('b')] : [])));
    const outline = outlineOf(long);
    assert.match(outline, /- s79: /);
    assert.match(outline, /\(20 more scans not listed here\)/);
});

test('the findings go with the outline where they are few', () => {
    const few = reportText(buildReportDigest([scanOf('s1', 'fail', [occurrence('occ_a')]), scanOf('s2', 'cantTell', [occurrence('occ_b')])]));
    assert.match(few, /HTML: <a id="occ_a">/);
    assert.match(few, /- occ_b \| cantTell/);
    const many = buildReportDigest([scanOf('s1', 'fail', Array.from({ length: 200 }, (_, i) => occurrence(`occ_${i}`)))]);
    assert.doesNotMatch(reportText(many), /HTML: <a id="occ_0">/);
});

test('the outline gives a scan\'s whole address when the scans share no long start', () => {
    const apart = buildReportDigest([{ ...scanOf('s1', 'fail', []), url: 'https://a.example/x' }, { ...scanOf('s2', 'fail', []), url: 'https://b.example/y' }]);
    assert.match(outlineOf(apart), /^Scans:\n- s1: Page s1, https:\/\/a\.example\/x: /m);
});

test('a text several findings share is given once: named in their lines, and said for the first one read whole', async () => {
    const listed = await run('list_findings', { outcome: 'fail' });
    assert.match(listed, /^\[W1\] No name$/m);
    assert.match(listed, /^s1: Page s1$/m);
    assert.match(listed, /^- occ_0 \| fail \| critical \| wcag-4\.1\.2-name \| s1 \| #occ_0 \| \[W1\]$/m);
    assert.equal(listed.match(/No name/g).length, 1);

    const read = await run('read_finding', { ids: ['occ_0', 'occ_1'] });
    assert.match(read, /occ_0: [\s\S]*How to fix it: Name it[\s\S]*occ_1: [\s\S]*How to fix it: as for occ_0/);
    assert.equal(read.match(/Nobody hears it/g).length, 1);
    assert.match(await run('read_finding', { ids: ['occ_1'] }), /How to fix it: Name it/);
});

test('a text only one finding has stays on its line', async () => {
    assert.match(await run('list_findings', { scan: 's2' }), /^1 finding, showing 1 to 1:\n- occ_q \| cantTell \| critical \| wcag-4\.1\.2-name \| s2 \(Page s2\) \| #occ_q \| No name$/);
});

test('findings are counted by what they share, most first, with where they are and one to read', async () => {
    const shared = buildReportDigest([
        scanOf('s1', 'fail', [occurrence('a', { target: ['nav a'] }), occurrence('b', { target: ['nav a'] }), occurrence('c', { target: ['#logo'] })]),
        scanOf('s2', 'fail', [occurrence('d', { target: ['nav a'] })]),
    ]);
    const counted = (input) => callTool(reportTools(shared, none).find((t) => t.name === 'count_findings'), input);
    assert.equal(await counted({ by: 'element' }), '4 findings in 2 groups by element, showing 1 to 2:\n'
        + `- nav a: 3, in 2 scans, such as ${shared.findings.find((f) => f.target === 'nav a').id}\n`
        + `- #logo: 1, in 1 scan, such as ${shared.findings.find((f) => f.target === '#logo').id}`);
    assert.match(await counted({ by: 'problem', scan: 's2' }), /^1 finding in 1 group by problem[\s\S]*- No name: 1, in 1 scan/);
    assert.equal(await counted({ by: 'rule', rule: '1.4.3' }), 'No finding matches.');
    await assert.rejects(async () => counted({}), /by/);
});

test('long drawing data, embedded files and styles are cut short in a finding\'s HTML, and what names an element is kept', () => {
    const path = 'M0 0 L10 10 '.repeat(20);
    const html = `<button aria-label="${'Open the menu of settings '.repeat(6)}" style="${'color: #777; '.repeat(20)}"><svg><path d="${path}"/></svg><img alt="Logo" src="data:image/png;base64,${'A'.repeat(300)}"></button>`;
    const short = compactHtml(html);
    assert.ok(short.includes(`aria-label="${'Open the menu of settings '.repeat(6)}"`));
    assert.ok(short.includes(`d="${path.slice(0, 40)}…"`));
    assert.ok(short.includes('src="data:image/png;base64,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA…"'.replace(/A+…/, `${'A'.repeat(40 - 'data:image/png;base64,'.length)}…`)));
    assert.ok(short.includes(`style="${'color: #777; '.repeat(20).slice(0, 120)}…"`));
    assert.ok(short.includes('alt="Logo"'));
    assert.ok(short.length < html.length / 2);
});

test('inline wrappers that only style their text are taken out of a finding\'s HTML, and those that name or hide something stay', () => {
    const html = '<pre class="code"><code><span class="token keyword">import</span> <span class="t"><span class="u">x</span></span></code><span aria-hidden="true">*</span><b role="img" aria-label="new">N</b><span>y</span></pre>';
    assert.equal(compactHtml(html), '<pre class="code"><code>import x</code><span aria-hidden="true">*</span><b role="img" aria-label="new">N</b>y</pre>');
    assert.equal(compactHtml('<span class="a">cut off'), 'cut off');
    assert.equal(compactHtml('</span>stray'), '</span>stray');
});

test('findings are listed a page at a time, and filtered', async () => {
    const first = await run('list_findings', { outcome: 'fail' });
    assert.match(first, /45 findings, showing 1 to 40/);
    assert.match(first, /offset 40/);
    assert.match(await run('list_findings', { outcome: 'fail', offset: 40 }), /showing 41 to 45/);
    assert.match(await run('list_findings', { scan: 's2' }), /^1 finding,/);
    assert.equal(await run('list_findings', { rule: '1.4.3' }), 'No finding matches.');
});

test('a finding is read whole, and one that is not there is said', async () => {
    const text = await run('read_finding', { ids: ['occ_q', 'occ_none'] });
    for (const part of ['<a id="occ_q">', 'Name it', 'Nobody hears it', '1. Tab to it', 'Passes when: It is named']) assert.ok(text.includes(part), part);
    assert.match(text, /occ_none: there is no such finding/);
});

test('input that is not what a tool takes is refused', async () => {
    await assert.rejects(async () => run('read_finding', {}), /ids/);
    await assert.rejects(async () => run('list_findings', { severity: 'huge' }), /severity/);
    await assert.rejects(async () => run('read_finding', { ids: Array(13).fill('occ_q') }), /12 at most/);
    await assert.rejects(async () => run('read_procedure', { criterion: '../x' }), /criterion/);
});

test('the steps to check a criterion come from the installed procedures, with its Understanding page', async () => {
    assert.match(await run('read_procedure', { criterion: '2.4.7' }), /Focus Visible[\s\S]*1\. [\s\S]*\n\nUnderstanding 2\.4\.7, for the reader: https:\/\/www\.w3\.org\/WAI\/WCAG22\/Understanding\/focus-visible\.html$/);
});

test('a finding read whole gives its criterion\'s Understanding page, once for findings that share it', async () => {
    const read = await run('read_finding', { ids: ['occ_0', 'occ_1'] });
    assert.match(read, /occ_0: [\s\S]*\nUnderstanding 4\.1\.2, for the reader: https:\/\/www\.w3\.org\/WAI\/WCAG22\/Understanding\/name-role-value\.html[\s\S]*occ_1: [\s\S]*\nUnderstanding 4\.1\.2, for the reader: as for occ_0/);
});

test('skills and documents have tools only when there are some, and their use is told', async () => {
    const names = (library) => reportTools(digest, library).map((t) => t.name);
    assert.deepEqual(names(none), ['list_findings', 'count_findings', 'read_finding', 'read_procedure', 'write_plan']);
    const library = { skills: [{ id: 'triage' }], references: ['policy.md'], readSkill: () => 'Text', search: () => [{ name: 'policy.md', heading: 'Scope', text: 'All' }] };
    const uses = [];
    const onUse = (_words, what) => uses.push(what);
    assert.equal(await run('read_skill', { skill: 'triage' }, library, { onUse }), 'Text');
    assert.match(await run('search_documents', { query: 'scope' }, library, { onUse }), /From policy\.md, "Scope"/);
    assert.deepEqual(uses, [{ skill: 'triage' }, { documents: ['policy.md'] }]);
});

test('pictures are asked for only where there are some, and come with what they are of', async () => {
    const names = (given, options) => reportTools(given, none, options).map((t) => t.name);
    const id = digest.findings[0].id;
    const pictured = { ...digest, findings: digest.findings.map((f) => (f.id === id ? { ...f, picture: true } : f)) };
    const getPicture = async () => ({ data: 'AAAA', mimeType: 'image/png' });
    assert.ok(!names(digest, { getPicture }).includes('look_at'));
    assert.ok(!names(pictured).includes('look_at'));
    const look = reportTools(pictured, none, { getPicture }).find((t) => t.name === 'look_at');
    assert.deepEqual(await callTool(look, { ids: [id, 'occ_none'] }), { text: `${id}: the picture below.\nocc_none: there is no picture of it.`, images: [{ data: 'AAAA', mimeType: 'image/png' }] });
    const broken = reportTools(pictured, none, { getPicture: async () => { throw new Error('its picture could not be read'); } }).find((t) => t.name === 'look_at');
    assert.deepEqual(await callTool(broken, { ids: [id] }), { text: `${id}: its picture could not be read`, images: [] });
});

test('a plan is sent back while it loses a failure, and then shown as it is', async () => {
    const shown = [];
    const tools = reportTools(digest, none, { onPlan: (plan) => shown.push(plan) });
    const write = (items) => callTool(tools.find((t) => t.name === 'write_plan'), { title: 'Plan', summary: 'All', items });
    const item = { title: 'Fix it', phase: 'now', why: 'x', fix: 'y', doneWhen: 'z' };
    const failing = [...new Set(digest.findings.filter((f) => f.outcome === 'fail').map((f) => f.rule))];
    assert.match(await write([{ ...item, findings: ['occ_none'] }]), /Not shown yet[\s\S]*no failure occ_none[\s\S]*in no item and not in leftOut/);
    assert.equal(shown.length, 0);
    assert.match(await write([{ ...item, rules: failing }]), /The reader sees it/);
    assert.equal(shown.length, 1);
    await write([{ ...item, findings: ['occ_none'] }]);
    assert.match(await write([{ ...item, findings: ['occ_none'] }]), /still has these problems/);
    assert.equal(shown.length, 2);
});

test('something that is not a digest is refused', () => {
    for (const value of [null, {}, { version: 2 }, { version: 1, totals: {}, scans: [] }]) assert.throws(() => checkDigest(value), /not a report/);
});

test('a comparison is told by what became of each element', async () => {
    const reportOf = (day, ids) => ({ runId: `r${day}`, timestamp: `2026-01-0${day}T10:00:00.000Z`, scenarioName: 'Shop', scans: [scanOf('s1', 'fail', ids.map((id) => occurrence(id)))] });
    const compared = buildComparisonDigest(diffReports(reportOf(1, ['occ_a', 'occ_b']), reportOf(2, ['occ_b', 'occ_c'])));
    assert.equal(checkDigest(compared), compared);
    const text = reportText(compared);
    assert.match(text, /1 new, 1 still failing, 1 fixed/);
    assert.match(text, /occ_c: fail, critical[\s\S]*Report 1: not failing\n {2}Report 2: fails/);
    assert.match(text, /no longer fail[\s\S]*- occ_a \| fixed/);
    const [list] = reportTools(compared, none);
    assert.match(await callTool(list, { change: 'new' }), /^1 finding,[\s\S]*occ_c/);
    await assert.rejects(async () => callTool(list, { scan: 's1' }), /scan/);
    const counted = await callTool(reportTools(compared, none).find((t) => t.name === 'count_findings'), { by: 'change' });
    assert.match(counted, /^3 findings in 3 groups by change[\s\S]*- new: 1, in 1 page, such as /);

    const library = { instructions: '', skills: [], references: [] };
    assert.match(instructionsFor(library, compared), /comparison of several reports/);
    assert.doesNotMatch(instructionsFor(library, digest), /comparison of several reports/);
    assert.deepEqual(carried(compared, library).always.map((p) => p.what), ['report', 'rules']);
});
