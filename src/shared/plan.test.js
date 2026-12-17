'use strict';

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { buildPlan, checkPlan, keepEdits, placeFindings, planForAgent, planHtml, planIssues, planMarkdown, stateOf, stateText } = require('./plan');

const finding = (id, rule, more = {}) => ({ id, rule, outcome: 'fail', severity: 'serious', scan: 's1', target: `#${id}`, html: 0, what: 1, ...more });
const DIGEST = {
    version: 1, title: 'Shop', url: 'https://shop.example/', date: '2026-03-04T10:00:00Z',
    scans: [{ id: 's1', url: 'https://shop.example/' }, { id: 's2', url: 'https://shop.example/cart' }],
    rules: [{ id: 'wcag-1.1.1-x', title: 'Images need text', standards: ['WCAG 1.1.1 (A)'] }, { id: 'r2', title: 'Contrast', standards: ['WCAG 1.4.3 (AA)'] }],
    findings: [finding('a', 'wcag-1.1.1-x', { severity: 'critical' }), finding('b', 'r2'), finding('c', 'r2', { scan: 's2' }), finding('d', 'r2'), finding('q', 'r2', { outcome: 'cantTell' })],
    texts: ['<img src="x">', 'It has *no* name'],
};
const item = (more) => ({ title: 'Name it', phase: 'now', why: 'Everyone meets it', fix: 'Add alt', doneWhen: 'It is read', ...more });
const PLAN = { title: 'Shop plan', summary: 'Two fixes.', items: [item({ findings: ['a'] }), item({ title: 'Colors', phase: 'next', findings: ['c'] })], leftOut: [{ why: 'A vendor\'s', rules: ['r2'] }] };

describe('what each item covers', () => {
    test('the failures it names, and the rest of each rule', () => {
        const { items, leftOut, notPlaced, problems } = placeFindings(PLAN, DIGEST);
        assert.deepEqual([...items, ...leftOut].map((l) => l.map((f) => f.id)), [['a'], ['c'], ['b', 'd']]);
        assert.deepEqual([notPlaced, problems], [[], []]);
    });

    test('a failure in no item is not lost, and one in two, or that does not exist, is a problem', () => {
        const { notPlaced, problems } = placeFindings({ items: [item({ findings: ['a', 'zz'] }), item({ findings: ['a'], why: '', phase: 'soon' })] }, DIGEST);
        assert.deepEqual(notPlaced.map((f) => f.id), ['b', 'c', 'd']);
        assert.deepEqual(problems, ['item 1: there is no failure zz', 'item 2: a is already in another item', 'item 2 covers no failure', 'item 2 has no "why"', 'item 2: "phase" is one of now, next, later']);
    });
});

describe('the documents', () => {
    const doc = buildPlan(PLAN, DIGEST);

    test('take their facts from the report', () => {
        const text = planMarkdown(doc, 'issues');
        assert.match(text, /^# Shop plan\n\nFrom the report Shop, https:\/\/shop\.example\/, 2026-03-04\.\n\nTwo fixes\.\n\n## Now\n\n### Name it/);
        assert.match(text, /\*\*Severity:\*\* critical\n\n\*\*Criteria:\*\* WCAG 1\.1\.1 \(A\)/);
        assert.match(text, /- #a, on https:\/\/shop\.example\/: It has \\\*no\\\* name\n\n```html\n<img src="x">\n```/);
        assert.match(text, /## Not in the plan\n\n- 2 failures: A vendor's/);
        assert.match(planMarkdown(doc, 'roadmap'), /Clears 1 failure on 1 page\. Worst severity: critical\./);
    });

    test('in HTML, text from the page stays text', () => {
        const html = planHtml(doc, 'issues', { 'item-1': '1 fixed' });
        assert.ok(!html.includes('<img'));
        assert.match(html, /<h3>Name it<\/h3>\n<p><strong>State:<\/strong> 1 fixed<\/p>/);
    });

    test('as issues for a tracker, by finding id', () => {
        assert.deepEqual(planIssues(doc).map((i) => [i.title, i.phase, i.severity, i.ids]), [['Name it', 'now', 'critical', ['a']], ['Colors', 'next', 'serious', ['c']]]);
    });

    test('a saved plan opens again, and other files do not', () => {
        assert.deepEqual(checkPlan(JSON.parse(JSON.stringify(doc))), doc);
        for (const other of [null, {}, { type: 'a11y-plan', version: 1, items: [] }, { ...doc, items: [{ title: 'x', phase: 'now' }] }]) assert.throws(() => checkPlan(other), /not a saved plan/);
    });
});

test('a new version keeps what the reader wrote, with the new text beside it, and what they took out stays out', () => {
    const before = buildPlan(PLAN, DIGEST);
    before.items[0] = { ...before.items[0], why: 'Mine', edited: ['why'] };
    before.removed = ['item-2'];
    const next = keepEdits(buildPlan({ ...PLAN, items: PLAN.items.map((i, n) => ({ ...i, id: `item-${n + 1}`, why: 'New', fix: 'New fix' })) }, DIGEST), before);
    assert.deepEqual(next.items.map((i) => [i.id, i.why, i.fix, i.suggested]), [['item-1', 'Mine', 'New fix', { why: 'New' }]]);
    assert.deepEqual(next.notPlaced.map((f) => f.id), ['c']);
    const told = planForAgent(next);
    assert.deepEqual([told.items[0].writtenByReader, told.items[0].findings, told.takenOutByReader], [['why'], ['a'], ['item-2']]);
});

describe('the state of an earlier plan', () => {
    const { items: [first] } = buildPlan({ items: [item({ rules: ['wcag-1.1.1-x', 'r2'] })] }, DIGEST);

    test('in a later report: gone is fixed only where its page was scanned', () => {
        const later = { ...DIGEST, scans: [DIGEST.scans[0]], findings: [finding('b', 'r2'), finding('d', 'r2', { outcome: 'cantTell' })] };
        const state = stateOf(first.findings, later);
        assert.deepEqual(state, { fixed: 1, failing: 1, review: 1, unscanned: 1 });
        assert.equal(stateText(state), '1 fixed, 1 still failing, 1 to review, 1 on pages not scanned');
        assert.equal(stateText(stateOf(first.findings, { ...DIGEST, findings: [] })), 'Done: all its failures are fixed');
    });

    test('in a comparison: as its last report has it', () => {
        const states = { a: ['fail', 'clear'], b: ['fail', 'fail'], c: ['fail', 'unscanned'] };
        const compared = { kind: 'comparison', context: 'time', findings: Object.entries(states).map(([id, s]) => ({ ...finding(id, 'r2'), states: s })) };
        assert.deepEqual(stateOf(first.findings, compared), { fixed: 1, failing: 1, review: 0, unscanned: 2 });
    });
});
