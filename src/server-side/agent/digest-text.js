'use strict';

/**
 * A digest from the page (shared/report-digest.js, shared/comparison-digest.js)
 * in words, for the chat's agent: the outline given with every message, and
 * its findings, on a line each or whole.
 */

const { isKnown, plainFor } = require('../../shared/plain-language');

const MAX_SCANS = 60;
const MAX_RULES = 60;
const MAX_PAGES = 30;

const SPREAD = {
    component: 'in most scans, few elements each: likely a shared component',
    template: 'in most scans, many elements each: likely a template',
    page: 'in few scans, many elements each: likely a page or state of its own',
    oneOff: 'in few scans, few elements each: one-off',
};
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const MAX_WHOLE_CHARS = 12_000;
const MAX_LINES_CHARS = 8_000;

const oneLine = (s, max = 200) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max)}…` : t; };
const more = (total, shown, what) => (total > shown ? [`(${total - shown} more ${what} not listed here)`] : []);

const isComparison = (digest) => digest.kind === 'comparison';

/** Throws when the page sent something that is not a digest. */
function checkDigest(digest) {
    const lists = isComparison(digest ?? {}) ? ['columns', 'narrative', 'cautions', 'pages'] : ['scans'];
    const ok = digest && digest.version === 1 && (isComparison(digest) || digest.totals)
        && [...lists, 'rules', 'findings', 'texts'].every((key) => Array.isArray(digest[key]));
    if (!ok) throw new Error('This is not a report the chat can read');
    return digest;
}

const CONTEXTS = {
    time: 'one subject scanned over time, oldest first',
    versions: 'versions of one subject, in the order the reader put them',
    variants: 'variants of one build, with no order between them',
};
const STATES = { fail: 'fails', review: 'a person has to decide', clear: 'not failing', unscanned: 'page not scanned' };
const CHANGES = ['new', 'on a new page', 'came back', 'still failing', 'to review', 'not scanned', 'fixed', 'in all', 'in some', 'in one'];

/** "2 new, 5 fixed", in the order that matters. */
function changesIn(findings) {
    const counts = new Map();
    for (const f of findings) counts.set(f.change, (counts.get(f.change) || 0) + 1);
    return CHANGES.filter((change) => counts.has(change)).map((change) => `${counts.get(change)} ${change}`).join(', ');
}

function comparisonOutline(digest) {
    const { columns, rules, pages, findings } = digest;
    const ofRule = Map.groupBy(findings, (f) => f.rule);
    const numbers = (counts) => counts.map((n) => n ?? 'not scanned').join(' | ');
    return [
        `Comparison: ${oneLine(digest.title) || 'no name'}`,
        ...(digest.note ? [`The reader's note on it: ${oneLine(digest.note, 1000)}`] : []),
        `What the reports are: ${CONTEXTS[digest.context] || digest.context}`,
        '', 'Reports, in order:',
        ...columns.map((c, i) => `${i + 1}. ${oneLine(c.label)}, ${c.date || 'no date'}: ${count(c.scans, 'page')} scanned, ${count(c.failures, 'failure')} on ${count(c.elements, 'element')}, score ${c.score ?? 'none'}`),
        '', `What the app says of it: ${oneLine(digest.headline)}. ${oneLine(digest.lead, 600)}`, ...digest.narrative.map((s) => `- ${oneLine(s, 600)}`),
        ...(digest.cautions.length ? ['', 'Cautions:', ...digest.cautions.map((s) => `- ${oneLine(s, 400)}`)] : []),
        '', `Failing elements, by what became of them: ${changesIn(findings) || 'none'}`,
        '', 'Failing elements by page, one number per report:',
        ...pages.slice(0, MAX_PAGES).map((p) => `- ${p.page}: ${numbers(p.counts)}`), ...more(pages.length, MAX_PAGES, 'pages'),
        '', 'Rules, with the failures in each report and what became of the elements listed:',
        ...rules.slice(0, MAX_RULES).map((r) => `- ${r.id} (${r.severity}): ${oneLine(r.title)}. ${numbers(r.counts)}. ${changesIn(ofRule.get(r.id) || []) || 'no element listed'}. ${r.standards.join(', ')}`),
        ...more(rules.length, MAX_RULES, 'rules'),
    ].join('\n');
}

function outlineOf(digest) {
    if (isComparison(digest)) return comparisonOutline(digest);
    const { totals, scans, rules } = digest;
    const scanLine = (s) => `- ${s.id}: ${oneLine(s.label) || 'no name'}, ${s.url}: ${s.skipped ? 'skipped' : `${count(s.failures, 'failure')}, ${s.cantTell} can't tell`}`;
    const ruleLine = (r) => `- ${r.id} (${r.severity}): ${oneLine(r.title)}. ${r.count} in ${count(r.scans, 'scan')}${r.spread ? `, ${SPREAD[r.spread] || r.spread}` : ''}. ${r.standards.join(', ')}`;
    const rulesOf = (outcome, title) => {
        const rows = rules.filter((r) => r.outcome === outcome);
        return rows.length ? ['', `${title}:`, ...rows.slice(0, MAX_RULES).map(ruleLine), ...more(rows.length, MAX_RULES, 'rules')] : [];
    };
    // The scans with most to fix first, when not all fit.
    const listed = scans.length > MAX_SCANS ? [...scans].sort((a, b) => b.failures - a.failures) : scans;
    const profiles = [...new Set(scans.flatMap((s) => s.profiles || []))];
    return [
        `Report: ${oneLine(digest.title) || 'no name'}`,
        `Address: ${digest.url}`,
        `Date: ${digest.date}`,
        `Checked against: ${profiles.join(', ') || 'not recorded'}`,
        `In view: ${count(totals.scans, 'scan')}, ${count(totals.failures, 'failure')}, ${count(totals.cantTell, "can't-tell result")}`,
        ...(digest.pattern ? [`How the failures are spread: ${digest.pattern}`] : []),
        '', 'Scans:', ...listed.slice(0, MAX_SCANS).map(scanLine), ...more(scans.length, MAX_SCANS, 'scans'),
        ...rulesOf('fail', 'Failures, by rule'),
        ...rulesOf('cantTell', "Can't tell, by rule: a person has to decide"),
    ].join('\n');
}

const textsOf = (digest) => (at) => (Number.isInteger(at) ? digest.texts[at] || '' : '');

const scanOf = (digest, f) => digest.scans.find((s) => s.id === f.scan);

function findingLine(digest, f) {
    const scan = isComparison(digest) ? null : scanOf(digest, f);
    const where = scan ? `${f.scan} (${oneLine(scan.label || scan.url, 60)})` : f.page;
    const became = isComparison(digest) ? f.change : `${f.outcome}${f.lean ? `, leans to ${f.lean}` : ''}`;
    return `- ${f.id} | ${became} | ${f.severity} | ${f.rule} | ${where} | ${oneLine(f.target, 160) || 'the page'} | ${oneLine(textsOf(digest)(f.what))}`;
}

function findingText(digest, f) {
    const textOf = textsOf(digest);
    const scan = isComparison(digest) ? null : scanOf(digest, f);
    const number = /\b\d+\.\d+\.\d+\b/.exec(f.rule)?.[0];
    const check = f.check === undefined ? null : JSON.parse(textOf(f.check));
    return [
        `${f.id}: ${f.outcome}, ${f.severity}, ${f.rule}`,
        `Standards: ${(digest.rules.find((r) => r.id === f.rule)?.standards || []).join(', ')}`,
        ...(isComparison(digest)
            ? [`Page: ${f.page}`, `What became of it: ${f.change}`, ...f.states.map((state, i) => `  Report ${i + 1}: ${STATES[state]}`), 'As the last report where it fails has it:']
            : [`Scan: ${f.scan}, ${scan?.label || ''}, ${f.page || scan?.url || ''}`]),
        `Element: ${f.target || 'the page'}`,
        `HTML: ${textOf(f.html)}`,
        ...(f.picture ? ['There is a picture of it.'] : []),
        `What is wrong: ${textOf(f.what)}`,
        `How to fix it: ${textOf(f.hint)}`,
        `Why this severity: ${textOf(f.why)}`,
        ...(f.lean ? [`The evidence leans to: ${f.lean}`] : []),
        ...(isKnown(f.rule, number) ? [`Who it affects, in general: ${plainFor(f.rule, number).impact}`] : []),
        ...(check ? ['How to check it by hand:', ...(check.steps || []).map((s, i) => `  ${i + 1}. ${s}`), `  Passes when: ${check.passWhen || ''}`, `  Fails when: ${check.failWhen || ''}`] : []),
    ].join('\n');
}

/**
 * What goes with every message: the outline, and the findings too where they
 * are few. Each look-up is another request that sends everything again.
 */
function reportText(digest) {
    const parts = [outlineOf(digest)];
    const toAct = isComparison(digest) ? (f) => f.states.at(-1) === 'fail' || digest.context === 'variants' : (f) => f.outcome === 'fail';
    const [first, rest] = isComparison(digest)
        ? ['Every element still to fix, whole, as read_finding gives it', 'The elements that no longer fail, as list_findings gives them']
        : ['Every failure, whole, as read_finding gives it', "Every can't-tell result, as list_findings gives it"];
    const whole = digest.findings.filter(toAct).map((f) => findingText(digest, f)).join('\n\n');
    if (whole && whole.length <= MAX_WHOLE_CHARS) parts.push(`${first}:\n\n${whole}`);
    const lines = digest.findings.filter((f) => !toAct(f)).map((f) => findingLine(digest, f)).join('\n');
    if (lines && lines.length <= MAX_LINES_CHARS) parts.push(`${rest}:\n${lines}`);
    return parts.join('\n\n');
}

module.exports = { CHANGES, checkDigest, count, findingLine, findingText, isComparison, outlineOf, reportText, textsOf };
